import {
  findMergeSuggestions,
  geoPoint,
  schema,
  withContext,
  type Database,
  type Transaction,
} from '@alocidadao/db';
import {
  ACTIVE_WORK_ORDER_STATUSES,
  DUE_SOON_DAYS,
  CLUSTERABLE_OCCURRENCE_STATUSES,
  MAX_SUGGESTIONS,
  NO_NEIGHBORHOOD,
  PANEL_SEARCH_LIMIT,
  reworkReasonSchema,
  type DeadlineStatus,
  type MapStatusFilter,
  type NeighborhoodsResponse,
  type OccurrenceDetail,
  type OccurrenceMapQuery,
  type OccurrenceMapResponse,
  type OccurrenceSummary,
  type OccurrenceSummaryQuery,
  type OccurrenceStatus,
  type PanelSearchResponse,
  type ReworkReason,
  type TeamOptionsResponse,
} from '@alocidadao/shared';
import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  ne,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import type { Storage } from '../storage/s3.js';
import { panelTransitionTarget } from '../workflow/panel-target.js';
import { loadFieldReports } from './field-reports.js';
import { occurrenceDepartmentScope, panelDbContext, type PanelIdentity } from './member.js';
import { offlineOf, statusChangedSql, statusEventAtSql } from '../status-event-time.js';
import { parseImpedimentReason, workOrderStatusSinceSql } from './work-order-sql.js';
import { otherOccurrenceStays } from './merge-rule.js';

const {
  categories,
  departments,
  occurrenceWorkflows,
  occurrences,
  photos,
  requests,
  routes,
  statusEvents,
  teams,
  users,
  workOrders,
} = schema;

/** Motivos da devolução guardados no evento (`details.reasons`), só os conhecidos. */
function reworkReasonsOf(details: unknown): ReworkReason[] {
  const reasons = (details as { reasons?: unknown } | null)?.reasons;
  if (!Array.isArray(reasons)) return [];
  return reasons.filter((r): r is ReworkReason => reworkReasonSchema.safeParse(r).success);
}

/** Máximo de pontos devolvidos pelo mapa; `total` traz a contagem real. */
/** A atividade sem as colunas do roteiro, que vão juntas em `route`. */
function withoutRouteColumns<
  T extends {
    routeId: unknown;
    routeName: unknown;
    routeDueAt: unknown;
    routeStopNumber: unknown;
    routeStopCount: unknown;
  },
>(row: T) {
  const {
    routeId: _routeId,
    routeName: _routeName,
    routeDueAt: _routeDueAt,
    routeStopNumber: _routeStopNumber,
    routeStopCount: _routeStopCount,
    ...rest
  } = row;
  return rest;
}

export const MAP_POINTS_LIMIT = 5000;

/** Mesma validade das fotos do cidadão (citizen/requests.ts). */
const PHOTO_URL_SECONDS = 15 * 60;

const SAO_PAULO_TIME_ZONE = 'America/Sao_Paulo';

/** Protocolo inteiro ou o começo dele: `2026-000123`, `2026-00`, `2026-7`. */
const PROTOCOL_QUERY = /^(\d{4})-(\d{1,6})$/;
/** Só o número do protocolo, como se fala ao telefone: `7`, `000007`. */
const PROTOCOL_NUMBER_QUERY = /^\d{1,6}$/;
/** O número do protocolo tem 6 dígitos (`2026-000007`). */
const PROTOCOL_NUMBER_DIGITS = 6;
const SEARCH_MIN_LENGTH = 3;

/**
 * Desde quando a ocorrência (a tabela `occurrences`, sem apelido, na consulta) está no status
 * atual: o `created_at` do evento mais recente da própria ocorrência (sem solicitação nem
 * atividade) com `to_status` igual ao status atual. Sem evento, a criação da ocorrência.
 */
export function statusSinceSql(): SQL<Date> {
  return sql<Date>`coalesce(
    (
      select max(se.created_at)
      from status_events se
      where se.tenant_id = occurrences.tenant_id
        and se.occurrence_id = occurrences.id
        and se.request_id is null
        and se.work_order_id is null
        and se.to_status = occurrences.status::text
    ),
    occurrences.created_at
  )`.mapWith(occurrences.createdAt);
}

/**
 * Contestação ainda sem novo atendimento (`occurrences`, sem apelido; J01): a hora da última
 * transição `citizen_contest` da ocorrência, se nenhuma conclusão em campo (`field_complete`)
 * veio depois dela; senão null. É o que marca "Contestada" na Triagem.
 */
export function pendingContestAtSql(): SQL<Date | null> {
  return sql<Date | null>`(
    select c.created_at
    from occurrence_step_events c
    join workflow_transitions ct on ct.id = c.transition_id and ct.trigger = 'citizen_contest'
    where c.tenant_id = occurrences.tenant_id
      and c.occurrence_id = occurrences.id
      and not exists (
        select 1
        from occurrence_step_events f
        join workflow_transitions ft on ft.id = f.transition_id and ft.trigger = 'field_complete'
        where f.tenant_id = c.tenant_id
          and f.occurrence_id = c.occurrence_id
          and f.created_at > c.created_at
      )
    order by c.created_at desc
    limit 1
  )`;
}

/**
 * Prazo atual da ocorrência (`occurrences`, sem apelido): o relógio único do painel.
 *
 * - Com instância de workflow aberta: o prazo da etapa atual (`step_due_at`, do prazo
 *   configurado na etapa). Numa etapa de campo com atividade ativa e data, vale a data
 *   combinada com a equipe ao atribuir (ela é o prazo daquela etapa).
 * - Sem workflow (legado): a data da atividade ativa, com a ocorrência em atendimento.
 *
 * Só vale para ocorrência na triagem ou em atendimento; nas outras, null.
 */
export function currentDueAtSql(): SQL<Date | null> {
  return sql<Date | null>`(
    case when occurrences.status in ('triage', 'in_progress') then coalesce(
      (
        select case
          when ws.step_type = 'field' and wo.due_at is not null then wo.due_at
          else ow.step_due_at
        end
        from occurrence_workflows ow
        join workflow_steps ws on ws.id = ow.current_step_id
        left join lateral (
          select w.due_at
          from work_orders w
          where w.tenant_id = occurrences.tenant_id
            and w.occurrence_id = occurrences.id
            and w.status in (${sqlList(ACTIVE_WORK_ORDER_STATUSES)})
          order by w.created_at desc, w.id desc
          limit 1
        ) wo on true
        where ow.tenant_id = occurrences.tenant_id
          and ow.occurrence_id = occurrences.id
          and ow.closed_at is null
        limit 1
      ),
      case when occurrences.status = 'in_progress' then (
        select w.due_at
        from work_orders w
        where w.tenant_id = occurrences.tenant_id
          and w.occurrence_id = occurrences.id
          and w.status in (${sqlList(ACTIVE_WORK_ORDER_STATUSES)})
        order by w.created_at desc, w.id desc
        limit 1
      ) end
    ) end
  )`.mapWith((value) => (value === null ? null : new Date(value)));
}

/**
 * Situação do prazo atual (`currentDueAtSql`), a regra única do painel: sem prazo, `none`; vencido,
 * `overdue`; a até `DUE_SOON_DAYS` dias de calendário de Brasília, `due_soon`; senão `on_time`.
 */
export function deadlineStatusSql(): SQL<DeadlineStatus> {
  return sql<DeadlineStatus>`(
    select case
      when d.due_at is null then 'none'
      when d.due_at < now() then 'overdue'
      when (d.due_at at time zone ${SAO_PAULO_TIME_ZONE})::date
        - (now() at time zone ${SAO_PAULO_TIME_ZONE})::date <= ${DUE_SOON_DAYS} then 'due_soon'
      else 'on_time'
    end
    from (select ${currentDueAtSql()} as due_at) d
  )`;
}

/** Relatos da ocorrência (`occurrences` sem apelido): as solicitações não canceladas. */
export function requestCountSql(): SQL<number> {
  return sql<number>`(
    select count(*)::int
    from requests rc
    where rc.tenant_id = occurrences.tenant_id
      and rc.occurrence_id = occurrences.id
      and rc.status <> 'cancelled'
  )`.mapWith(Number);
}

/**
 * Risco da ocorrência (#11): algum relato não cancelado com `has_risk` (o OR dos relatos).
 * `occurrence` é a tabela ou o apelido da ocorrência no SQL de quem chama; o índice parcial
 * `requests_has_risk_index` atende a busca.
 */
export function occurrenceHasRiskSql(occurrence: SQL = sql.raw('occurrences')): SQL<boolean> {
  return sql<boolean>`exists (
    select 1
    from requests rr
    where rr.tenant_id = ${occurrence}.tenant_id
      and rr.occurrence_id = ${occurrence}.id
      and rr.status <> 'cancelled'
      and rr.has_risk
  )`;
}

/** Endereço do primeiro relato da ocorrência (o mesmo que a gaveta mostra no título). */
export function firstAddressSql(): SQL<string | null> {
  return sql<string | null>`(
    select ra.address
    from requests ra
    where ra.tenant_id = occurrences.tenant_id
      and ra.occurrence_id = occurrences.id
      and ra.status <> 'cancelled'
    order by ra.created_at, ra.id
    limit 1
  )`;
}

/** Protocolo da solicitação não cancelada mais antiga: o número que as filas mostram (J07). */
export function firstProtocolSql(): SQL<string | null> {
  return sql<string | null>`(
    select rp.protocol
    from requests rp
    where rp.tenant_id = occurrences.tenant_id
      and rp.occurrence_id = occurrences.id
      and rp.status <> 'cancelled'
    order by rp.created_at, rp.id
    limit 1
  )`;
}

/** Lista de status para usar dentro de `in (...)` num SQL próprio. */
export function sqlList(values: readonly string[]): SQL {
  return sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );
}

/** Hoje (AAAA-MM-DD) no fuso da prefeitura, `America/Sao_Paulo`. */
export function todayInSaoPaulo(now: Date = new Date()): string {
  // en-CA formata como AAAA-MM-DD.
  return new Intl.DateTimeFormat('en-CA', { timeZone: SAO_PAULO_TIME_ZONE }).format(now);
}

/** Data AAAA-MM-DD somada de `days` dias. */
export function addDays(date: string, days: number): string {
  const value = new Date(`${date}T12:00:00Z`);
  value.setUTCDate(value.getUTCDate() + days);
  return value.toISOString().slice(0, 10);
}

/** geometry em modo xy: x = longitude, y = latitude. */
const toGeoPoint = ({ x, y }: { x: number; y: number }) => ({ lat: y, lng: x });

const MAP_STATUSES: Record<MapStatusFilter, OccurrenceStatus[]> = {
  open_and_in_progress: ['triage', 'in_progress', 'pending_utility'],
  open: ['triage'],
  in_progress: ['in_progress'],
  pending_utility: ['pending_utility'],
};

/** Pontos do mapa no alcance, filtrados por status, categoria e período (criação). */
export async function loadOccurrenceMap(
  db: Database,
  identity: PanelIdentity,
  query: OccurrenceMapQuery,
): Promise<OccurrenceMapResponse> {
  const { tenantId } = identity;
  const where = and(
    eq(occurrences.tenantId, tenantId),
    // O prazo vale para triagem e atendimento (relógio único): o filtro de prazo não muda o status.
    inArray(occurrences.status, MAP_STATUSES[query.status]),
    query.deadline ? sql`${deadlineStatusSql()} = ${query.deadline}` : undefined,
    query.categoryId ? eq(occurrences.categoryId, query.categoryId) : undefined,
    neighborhoodCondition(query.neighborhood),
    query.days === null
      ? undefined
      : sql`${occurrences.createdAt} >= now() - make_interval(days => ${query.days})`,
    occurrenceDepartmentScope(identity),
  );
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [total] = await tx
      .select({ n: count() })
      .from(occurrences)
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(where);
    const rows = await tx
      .select({
        id: occurrences.id,
        location: occurrences.location,
        categoryId: categories.id,
        categoryName: categories.name,
        icon: categories.icon,
        iconGroup: categories.iconGroup,
        status: occurrences.status,
        requestCount: requestCountSql(),
        hasRisk: occurrenceHasRiskSql(),
        address: firstAddressSql(),
        statusSince: statusSinceSql(),
        deadlineStatus: deadlineStatusSql(),
        dueAt: currentDueAtSql(),
      })
      .from(occurrences)
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(where)
      .orderBy(desc(occurrences.createdAt), asc(occurrences.id))
      .limit(MAP_POINTS_LIMIT);
    return {
      total: total!.n,
      items: rows.map((row) => ({
        ...row,
        location: toGeoPoint(row.location),
        statusSince: row.statusSince.toISOString(),
        dueAt: row.dueAt?.toISOString() ?? null,
      })),
    };
  });
}

/**
 * Totais do mapa: triagem, em atendimento, a vencer e atrasadas. Respeita categoria, período,
 * bairro e setores; ignora status e prazo.
 */
export async function loadOccurrenceSummary(
  db: Database,
  identity: PanelIdentity,
  query: OccurrenceSummaryQuery,
): Promise<OccurrenceSummary> {
  const where = and(
    eq(occurrences.tenantId, identity.tenantId),
    query.categoryId ? eq(occurrences.categoryId, query.categoryId) : undefined,
    neighborhoodCondition(query.neighborhood),
    query.days === null
      ? undefined
      : sql`${occurrences.createdAt} >= now() - make_interval(days => ${query.days})`,
    occurrenceDepartmentScope(identity),
  );
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [row] = await tx
      .select({
        triage: sql<number>`count(*) filter (where ${occurrences.status} = 'triage')::int`,
        inProgress: sql<number>`count(*) filter (where ${occurrences.status} = 'in_progress')::int`,
        pendingUtility: sql<number>`count(*) filter (where ${occurrences.status} = 'pending_utility')::int`,
        dueSoon: sql<number>`count(*) filter (where ${deadlineStatusSql()} = 'due_soon')::int`,
        overdue: sql<number>`count(*) filter (where ${deadlineStatusSql()} = 'overdue')::int`,
      })
      .from(occurrences)
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(where);
    return row!;
  });
}

/**
 * Filtro de bairro sobre `occurrences` (sem apelido): `NO_NEIGHBORHOOD` pede as sem bairro;
 * um nome, as daquele bairro. Undefined (sem filtro) quando não há valor.
 */
export function neighborhoodCondition(value: string | undefined): SQL | undefined {
  if (value === undefined) return undefined;
  if (value === NO_NEIGHBORHOOD) return sql`${occurrences.neighborhood} is null`;
  return eq(occurrences.neighborhood, value);
}

/**
 * Bairros efetivos da prefeitura (camada própria, senão a malha do IBGE) em ordem pt-BR. O
 * contexto da prefeitura é o que libera as linhas de `effective_neighborhoods`.
 */
export async function loadNeighborhoods(
  db: Database,
  identity: PanelIdentity,
): Promise<NeighborhoodsResponse> {
  const { result, open } = await withContext(db, panelDbContext(identity), async (tx) => ({
    result: await tx.execute<{ name: string; source: 'ibge' | 'tenant' }>(
      sql`select distinct name, source from effective_neighborhoods(${identity.tenantId}::uuid)`,
    ),
    // Ocorrências abertas por bairro, no alcance de quem pede: o filtro mostra onde há o que ver,
    // em vez de 687 nomes iguais que levavam a "Nenhuma ocorrência" (A329).
    open: await tx
      .select({ name: occurrences.neighborhood, n: count() })
      .from(occurrences)
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(
        and(
          eq(occurrences.tenantId, identity.tenantId),
          inArray(occurrences.status, MAP_STATUSES.open_and_in_progress),
          sql`${occurrences.neighborhood} is not null`,
          occurrenceDepartmentScope(identity),
        ),
      )
      .groupBy(occurrences.neighborhood),
  }));
  const items = result.rows.map((row) => row.name).toSorted((a, b) => a.localeCompare(b, 'pt-BR'));
  const known = new Set(items);
  const openCounts = Object.fromEntries(
    open.flatMap((row) => (row.name && known.has(row.name) ? [[row.name, row.n]] : [])),
  );
  return { items, source: result.rows[0]?.source ?? null, openCounts };
}

/** Escapa `%`, `_` e `\` para o texto valer literalmente no ILIKE. */
const escapeLike = (text: string) => text.replace(/[\\%_]/g, (char) => `\\${char}`);

/**
 * A parte de protocolo da busca: com formato de protocolo, pelo começo dele ("2026-7" também
 * acha a 2026-000007); só o número ("7", "000007"), pelo número, de qualquer ano. Undefined
 * quando o texto não tem cara de protocolo.
 */
export function protocolCondition(rawQuery: string): SQL | undefined {
  const q = rawQuery.trim();
  const protocol = PROTOCOL_QUERY.exec(q);
  if (protocol) {
    const [, year, number] = protocol;
    const byPrefix = sql`${requests.protocol} like ${`${q}%`}`;
    // "2026-7" é a 2026-000007, não o começo de um protocolo (o número tem zeros à esquerda).
    if (number!.startsWith('0') || number!.length === PROTOCOL_NUMBER_DIGITS) return byPrefix;
    return or(
      byPrefix,
      eq(requests.protocol, `${year}-${number!.padStart(PROTOCOL_NUMBER_DIGITS, '0')}`),
    );
  }
  if (PROTOCOL_NUMBER_QUERY.test(q) && Number(q) > 0) {
    return sql`${requests.protocol} like ${`%-${q.padStart(PROTOCOL_NUMBER_DIGITS, '0')}`}`;
  }
  return undefined;
}

/**
 * Regra de texto da busca: o protocolo (`protocolCondition`); com formato de protocolo com ano,
 * só ele. Com pelo menos 3 caracteres, também o endereço da solicitação (`requests`, sem
 * apelido): "120" pode ser o número da casa. Undefined quando o texto é curto demais.
 */
export function searchCondition(rawQuery: string): SQL | undefined {
  const q = rawQuery.trim();
  const protocol = protocolCondition(q);
  if (PROTOCOL_QUERY.test(q)) return protocol;
  const address =
    q.length >= SEARCH_MIN_LENGTH ? ilike(requests.address, `%${escapeLike(q)}%`) : undefined;
  if (protocol && address) return or(protocol, address);
  return protocol ?? address;
}

/**
 * Busca do mapa: com formato de protocolo, pelo começo do protocolo; senão, com pelo menos 3
 * caracteres, no endereço das solicitações. Uma linha por ocorrência (a solicitação mais antiga
 * que casou), só ocorrências não juntadas e no alcance.
 */
export async function searchOccurrences(
  db: Database,
  identity: PanelIdentity,
  rawQuery: string,
): Promise<PanelSearchResponse> {
  const match = searchCondition(rawQuery);
  if (!match) return { items: [] };

  const { tenantId } = identity;
  return withContext(db, panelDbContext(identity), async (tx) => {
    const matches = tx
      .selectDistinctOn([occurrences.id], {
        occurrenceId: sql<string>`${occurrences.id}`.as('occurrence_id'),
        protocol: sql<string>`${requests.protocol}`.as('protocol'),
        categoryName: sql<string>`${categories.name}`.as('category_name'),
        address: sql<string | null>`${requests.address}`.as('address'),
        status: sql<OccurrenceStatus>`${occurrences.status}`.as('status'),
        requestCancelled: sql<boolean>`${requests.status} = 'cancelled'`.as('request_cancelled'),
        lat: sql<number>`ST_Y(${occurrences.location})`.mapWith(Number).as('lat'),
        lng: sql<number>`ST_X(${occurrences.location})`.mapWith(Number).as('lng'),
      })
      .from(requests)
      .innerJoin(occurrences, eq(occurrences.id, requests.occurrenceId))
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(
        and(
          eq(requests.tenantId, tenantId),
          // O relato cancelado só pelo protocolo: o sino cita "Relato 2026-000020: cancelado
          // pelo cidadão", e quem busca o número acha a ocorrência dele.
          or(ne(requests.status, 'cancelled'), protocolCondition(rawQuery)),
          ne(occurrences.status, 'merged'),
          match,
          occurrenceDepartmentScope(identity),
        ),
      )
      .orderBy(occurrences.id, asc(requests.createdAt), asc(requests.id))
      .as('matches');
    const rows = await tx
      .select()
      .from(matches)
      .orderBy(
        // Em triagem, em atendimento e pendentes primeiro; dentro de cada grupo, pelo protocolo.
        sql`(${matches.status} in ('triage', 'in_progress', 'pending_utility')) desc`,
        asc(matches.protocol),
      )
      .limit(PANEL_SEARCH_LIMIT);
    return {
      items: rows.map(({ lat, lng, requestCancelled, ...row }) => ({
        ...row,
        ...(requestCancelled ? { requestCancelled: true } : {}),
        location: { lat: Number(lat), lng: Number(lng) },
      })),
    };
  });
}

/**
 * Ocorrência no alcance de quem usa o painel, com a categoria e o setor; undefined quando não
 * existe, é de outra prefeitura (RLS), está fora do alcance ou, sem `includeMerged`, foi
 * juntada (o painel responde 404 `occurrence_not_found` nos três casos). Com `lock`, trava a
 * linha da ocorrência (`FOR UPDATE`). Deve rodar no contexto da prefeitura.
 */
export async function findScopedOccurrence(
  tx: Transaction,
  identity: PanelIdentity,
  occurrenceId: string,
  options: { lock?: boolean; includeMerged?: boolean } = {},
) {
  const query = tx
    .select({
      id: occurrences.id,
      status: occurrences.status,
      location: occurrences.location,
      categoryId: occurrences.categoryId,
      statusSince: statusSinceSql(),
      category: {
        id: categories.id,
        name: categories.name,
        icon: categories.icon,
        iconGroup: categories.iconGroup,
        clusterRadiusM: categories.clusterRadiusM,
        defaultDeadlineDays: categories.defaultDeadlineDays,
        departmentId: categories.departmentId,
        departmentName: departments.name,
      },
    })
    .from(occurrences)
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .innerJoin(departments, eq(departments.id, categories.departmentId))
    .where(
      and(
        eq(occurrences.tenantId, identity.tenantId),
        eq(occurrences.id, occurrenceId),
        options.includeMerged ? undefined : ne(occurrences.status, 'merged'),
        occurrenceDepartmentScope(identity),
      ),
    );
  const [row] = options.lock ? await query.for('update', { of: occurrences }) : await query;
  if (!row) return undefined;
  return { ...row, location: toGeoPoint(row.location) };
}

export type ScopedOccurrence = NonNullable<Awaited<ReturnType<typeof findScopedOccurrence>>>;

/**
 * Painel do ponto: a ocorrência, os relatos não cancelados (mais antigos primeiro, com a
 * distância ao centro e a miniatura da primeira foto do relato), as sugestões de junção e a
 * atividade ativa. Nada que identifique cidadão. undefined fora do alcance.
 */
export async function loadOccurrenceDetail(
  db: Database,
  storage: Storage | undefined,
  identity: PanelIdentity,
  occurrenceId: string,
): Promise<OccurrenceDetail | undefined> {
  const loaded = await withContext(db, panelDbContext(identity), async (tx) => {
    const occurrence = await findScopedOccurrence(tx, identity, occurrenceId);
    if (!occurrence) return undefined;

    const [questions] = await tx
      .select({ extraFields: categories.extraFields })
      .from(categories)
      .where(
        and(eq(categories.tenantId, identity.tenantId), eq(categories.id, occurrence.categoryId)),
      );

    const reports = await tx
      .select({
        id: requests.id,
        protocol: requests.protocol,
        description: requests.description,
        address: requests.address,
        createdAt: requests.createdAt,
        extra: requests.extra,
        distanceM: sql<number>`round(ST_Distance(
          ${requests.location}::geography,
          ${occurrences.location}::geography
        ))::int`.mapWith(Number),
        photoKey: sql<string | null>`(
          select p.storage_key
          from photos p
          where p.tenant_id = requests.tenant_id
            and p.request_id = requests.id
            and p.purpose = 'report'
          order by p.created_at, p.id
          limit 1
        )`,
      })
      .from(requests)
      .innerJoin(occurrences, eq(occurrences.id, requests.occurrenceId))
      .where(and(eq(requests.occurrenceId, occurrenceId), ne(requests.status, 'cancelled')))
      .orderBy(asc(requests.createdAt), asc(requests.id));

    // Relatos que o cidadão cancelou: fora da contagem e das ações, mas a gaveta mostra o que
    // foi e quando (quem abre um relato cancelado em "Todos os relatos" não vê uma gaveta vazia).
    const cancelled = await tx
      .select({
        protocol: requests.protocol,
        description: requests.description,
        address: requests.address,
        createdAt: requests.createdAt,
        cancelledAt: requests.statusChangedAt,
      })
      .from(requests)
      .where(and(eq(requests.occurrenceId, occurrenceId), eq(requests.status, 'cancelled')))
      .orderBy(asc(requests.createdAt), asc(requests.id));

    // A sugestão é sempre da mesma categoria, e portanto do mesmo setor: já está no alcance.
    const suggestions = CLUSTERABLE_OCCURRENCE_STATUSES.includes(occurrence.status)
      ? await findMergeSuggestions(tx, { occurrenceId, limit: MAX_SUGGESTIONS })
      : [];

    const [activeWorkOrder] = await tx
      .select({
        id: workOrders.id,
        status: workOrders.status,
        teamId: workOrders.teamId,
        teamName: teams.name,
        dueAt: workOrders.dueAt,
        impedimentReason: workOrders.impedimentReason,
        managerInstructions: workOrders.managerInstructions,
        statusSince: workOrderStatusSinceSql(),
        // Parada de roteiro (#13): o número como no detalhe do roteiro (só as que seguem nele,
        // na ordem) e o total. Tirada do roteiro não conta.
        routeId: routes.id,
        routeName: routes.name,
        routeDueAt: routes.dueAt,
        routeStopNumber: sql<number | null>`(
          select count(*)::int from work_orders w2
          where w2.tenant_id = ${workOrders.tenantId} and w2.route_id = ${workOrders.routeId}
            and w2.route_removed_at is null and w2.status <> 'cancelled'
            and (w2.route_position, w2.id) <= (${workOrders.routePosition}, ${workOrders.id})
        )`,
        routeStopCount: sql<number | null>`(
          select count(*)::int from work_orders w2
          where w2.tenant_id = ${workOrders.tenantId} and w2.route_id = ${workOrders.routeId}
            and w2.route_removed_at is null and w2.status <> 'cancelled'
        )`,
      })
      .from(workOrders)
      .innerJoin(teams, eq(teams.id, workOrders.teamId))
      .leftJoin(
        routes,
        and(
          eq(routes.tenantId, workOrders.tenantId),
          eq(routes.id, workOrders.routeId),
          isNull(workOrders.routeRemovedAt),
        ),
      )
      .where(
        and(
          eq(workOrders.occurrenceId, occurrenceId),
          inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]),
        ),
      )
      .limit(1);

    // O evento que levou a atividade ao status atual. Em "Ajuste pedido" e "Impedida", traz o que
    // foi dito (a mensagem do gestor e os motivos, ou a nota do agente) e quem disse; em todos,
    // o selo "Registrado sem internet" (#22). Mudar só o prazo não conta.
    const [statusEvent] = activeWorkOrder
      ? await tx
          .select({
            comment: statusEvents.comment,
            details: statusEvents.details,
            authorName: users.name,
            at: statusEventAtSql(),
            connection: statusEvents.connection,
            receivedAt: statusEvents.createdAt,
          })
          .from(statusEvents)
          .leftJoin(users, eq(users.id, statusEvents.actorUserId))
          .where(
            and(
              eq(statusEvents.workOrderId, activeWorkOrder.id),
              eq(statusEvents.toStatus, activeWorkOrder.status),
              statusChangedSql(),
            ),
          )
          .orderBy(desc(statusEventAtSql()), desc(statusEvents.id))
          .limit(1)
      : [];
    const statusNote =
      activeWorkOrder?.status === 'rework_requested' || activeWorkOrder?.status === 'impeded'
        ? statusEvent
        : undefined;

    const fieldReports = await loadFieldReports(tx, occurrenceId, storage);

    // Concluída: o texto e as fotos que a Revisão publicou para quem relatou (a mesma regra do
    // app do cidadão: a última atividade concluída, se já publicada).
    let publication: {
      publicNote: string | null;
      publishedAt: Date;
      teamName: string | null;
      photoKeys: string[];
    } | null = null;
    if (occurrence.status === 'awaiting_confirmation' || occurrence.status === 'completed') {
      const [order] = await tx
        .select({
          id: workOrders.id,
          publicNote: workOrders.publicNote,
          publishedAt: workOrders.publishedAt,
          teamName: teams.name,
        })
        .from(workOrders)
        .leftJoin(teams, eq(teams.id, workOrders.teamId))
        .where(and(eq(workOrders.occurrenceId, occurrenceId), eq(workOrders.status, 'completed')))
        .orderBy(sql`${workOrders.completedAt} desc nulls last`, desc(workOrders.createdAt))
        .limit(1);
      if (order?.publishedAt) {
        const published = await tx
          .select({ storageKey: photos.storageKey })
          .from(photos)
          .where(
            and(
              eq(photos.workOrderId, order.id),
              eq(photos.purpose, 'completion'),
              eq(photos.review, 'published'),
              isNull(photos.fieldReportId),
            ),
          )
          .orderBy(asc(photos.createdAt), asc(photos.id));
        publication = {
          publicNote: order.publicNote?.trim() ? order.publicNote : null,
          publishedAt: order.publishedAt,
          teamName: order.teamName,
          photoKeys: published.map((photo) => photo.storageKey),
        };
      }
    }

    return {
      publication,
      occurrence,
      hasQuestions: (questions?.extraFields.length ?? 0) > 0,
      reports,
      cancelled,
      suggestions,
      activeWorkOrder: activeWorkOrder ?? null,
      statusNote: statusNote ?? null,
      statusEvent: statusEvent ?? null,
      fieldReports,
    };
  });
  if (!loaded) return undefined;
  const {
    publication,
    occurrence,
    hasQuestions,
    reports,
    cancelled,
    suggestions,
    activeWorkOrder,
    statusNote,
    statusEvent,
    fieldReports,
  } = loaded;

  return {
    publication: publication
      ? {
          publicNote: publication.publicNote,
          publishedAt: publication.publishedAt.toISOString(),
          teamName: publication.teamName,
          photoUrls: storage
            ? await Promise.all(
                publication.photoKeys.map((key) => storage.presignGet(key, PHOTO_URL_SECONDS)),
              )
            : [],
        }
      : null,
    id: occurrence.id,
    status: occurrence.status,
    statusSince: occurrence.statusSince.toISOString(),
    category: { ...occurrence.category, hasQuestions },
    address: reports[0]?.address ?? cancelled[0]?.address ?? null,
    location: occurrence.location,
    requestCount: reports.length,
    cancelledRequests: cancelled.map((row) => ({
      protocol: row.protocol,
      description: row.description.trim() === '' ? null : row.description,
      createdAt: row.createdAt.toISOString(),
      cancelledAt: row.cancelledAt.toISOString(),
    })),
    requests: await Promise.all(
      reports.map(async (report) => ({
        id: report.id,
        protocol: report.protocol,
        // Sem observação: o cidadão deixou o texto em branco.
        description: report.description.trim() === '' ? null : report.description,
        createdAt: report.createdAt.toISOString(),
        distanceM: report.distanceM,
        answers: report.extra.answers ?? null,
        photoUrl:
          storage && report.photoKey
            ? await storage.presignGet(report.photoKey, PHOTO_URL_SECONDS)
            : null,
      })),
    ),
    suggestions: suggestions.map(({ status, ...suggestion }) => ({
      ...suggestion,
      description: suggestion.description?.trim() ? suggestion.description : null,
      suggestedStays: otherOccurrenceStays({
        openedHasWorkOrder: activeWorkOrder != null,
        otherHasWorkOrder: suggestion.hasActiveWorkOrder,
        openedStatus: occurrence.status,
        otherStatus: status,
      }),
    })),
    activeWorkOrder: activeWorkOrder
      ? {
          ...withoutRouteColumns(activeWorkOrder),
          route:
            activeWorkOrder.routeId && activeWorkOrder.routeName
              ? {
                  id: activeWorkOrder.routeId,
                  name: activeWorkOrder.routeName,
                  dueAt: activeWorkOrder.routeDueAt!.toISOString(),
                  stopNumber: activeWorkOrder.routeStopNumber ?? 0,
                  stopCount: activeWorkOrder.routeStopCount ?? 0,
                }
              : null,
          dueAt: activeWorkOrder.dueAt?.toISOString() ?? null,
          statusSince: activeWorkOrder.statusSince.toISOString(),
          impedimentReason:
            activeWorkOrder.status === 'impeded'
              ? parseImpedimentReason(activeWorkOrder.impedimentReason)
              : null,
          managerInstructions: activeWorkOrder.managerInstructions?.trim()
            ? activeWorkOrder.managerInstructions
            : null,
          offline: statusEvent ? offlineOf(statusEvent.connection, statusEvent.receivedAt) : null,
          statusNote: statusNote
            ? {
                text: statusNote.comment?.trim() ? statusNote.comment : null,
                reasons: reworkReasonsOf(statusNote.details),
                authorName: statusNote.authorName,
                at: statusNote.at.toISOString(),
              }
            : null,
        }
      : null,
    fieldReports,
  };
}

/**
 * Equipes do setor da categoria para atribuir a ocorrência: as com base primeiro, da mais
 * perto para a mais longe, depois as sem base; em cada grupo, por nome. A sugerida é a
 * primeira com base. O prazo padrão é hoje (São Paulo) mais o prazo da categoria.
 */
/**
 * Prazo configurado (dias) da etapa de campo da ocorrência: a atual, se já é de campo; senão, a
 * primeira etapa de campo que sai da atual (o "atribuir"). Null sem workflow ou sem prazo. É o
 * padrão da data ao atribuir: a data combinada vira o prazo da etapa de campo.
 */
export async function fieldStepSlaDays(
  tx: Transaction,
  tenantId: string,
  occurrenceId: string,
): Promise<number | null> {
  const result = await tx.execute<{ days: number | null }>(sql`
    select coalesce(
      (
        select ws.sla_days
        from occurrence_workflows ow
        join workflow_steps ws on ws.tenant_id = ow.tenant_id and ws.id = ow.current_step_id
        where ow.tenant_id = ${tenantId}
          and ow.occurrence_id = ${occurrenceId}
          and ow.closed_at is null
          and ws.step_type = 'field'
        limit 1
      ),
      (
        select ts.sla_days
        from occurrence_workflows ow
        join workflow_transitions t
          on t.tenant_id = ow.tenant_id and t.from_step_id = ow.current_step_id
        join workflow_steps ts on ts.tenant_id = t.tenant_id and ts.id = t.to_step_id
        where ow.tenant_id = ${tenantId}
          and ow.occurrence_id = ${occurrenceId}
          and ow.closed_at is null
          and ts.step_type = 'field'
        order by t.sort_order, t.id
        limit 1
      )
    ) as days
  `);
  const days = result.rows[0]?.days;
  return days === null || days === undefined ? null : Number(days);
}

export async function loadTeamOptions(
  db: Database,
  identity: PanelIdentity,
  occurrenceId: string,
  requestedDepartmentId?: string,
): Promise<TeamOptionsResponse | undefined> {
  const { tenantId } = identity;
  return withContext(db, panelDbContext(identity), async (tx) => {
    const occurrence = await findScopedOccurrence(tx, identity, occurrenceId);
    if (!occurrence) return undefined;

    let targetDepartmentId = occurrence.category.departmentId;
    let targetDepartmentName = occurrence.category.departmentName;

    if (requestedDepartmentId) {
      const [dept] = await tx
        .select({ id: departments.id, name: departments.name })
        .from(departments)
        .where(and(eq(departments.tenantId, tenantId), eq(departments.id, requestedDepartmentId)))
        .limit(1);
      if (dept) {
        targetDepartmentId = dept.id;
        targetDepartmentName = dept.name;
      }
    } else {
      // Atribuir pela Triagem: as equipes são as da etapa para onde "atribuir" leva (BUG-01).
      const target = await panelTransitionTarget(tx, tenantId, occurrenceId, 'atribuir');
      const [inst] = target
        ? [target]
        : await tx
            .select({
              departmentId: occurrenceWorkflows.currentDepartmentId,
              departmentName: departments.name,
            })
            .from(occurrenceWorkflows)
            .leftJoin(departments, eq(departments.id, occurrenceWorkflows.currentDepartmentId))
            .where(
              and(
                eq(occurrenceWorkflows.tenantId, tenantId),
                eq(occurrenceWorkflows.occurrenceId, occurrenceId),
                isNull(occurrenceWorkflows.closedAt),
              ),
            )
            .limit(1);
      if (inst?.departmentId && inst.departmentName) {
        targetDepartmentId = inst.departmentId;
        targetDepartmentName = inst.departmentName;
      }
    }

    const distance = sql<number | null>`round(ST_Distance(
      ${teams.baseLocation}::geography,
      ${geoPoint(occurrence.location)}::geography
    ))::int`;
    const rows = await tx
      .select({
        id: teams.id,
        name: teams.name,
        // Agente ativo: vínculo field_agent ativo na prefeitura.
        activeAgentCount: sql<number>`(
          select count(*)::int
          from team_members tm
          join memberships m
            on m.tenant_id = tm.tenant_id
            and m.user_id = tm.user_id
            and m.role = 'field_agent'
            and m.status = 'active'
          where tm.tenant_id = teams.tenant_id and tm.team_id = teams.id
        )`.mapWith(Number),
        openWorkOrderCount: sql<number>`(
          select count(*)::int
          from work_orders w
          where w.tenant_id = teams.tenant_id
            and w.team_id = teams.id
            and w.status in (${sqlList(ACTIVE_WORK_ORDER_STATUSES)})
        )`.mapWith(Number),
        baseDistanceM: distance,
      })
      .from(teams)
      .where(
        and(
          eq(teams.tenantId, tenantId),
          eq(teams.departmentId, targetDepartmentId),
          // Desativada não recebe atividade nem é sugerida (#23).
          eq(teams.active, true),
        ),
      )
      .orderBy(sql`${distance} asc nulls last`, asc(teams.name), asc(teams.id));

    const items = rows.map((row) => ({
      ...row,
      baseDistanceM: row.baseDistanceM === null ? null : Number(row.baseDistanceM),
    }));
    return {
      suggestedTeamId: items.find((team) => team.baseDistanceM !== null)?.id ?? null,
      defaultDueDate: addDays(
        todayInSaoPaulo(),
        (await fieldStepSlaDays(tx, tenantId, occurrenceId)) ??
          occurrence.category.defaultDeadlineDays,
      ),
      departmentName: targetDepartmentName,
      items,
    };
  });
}
