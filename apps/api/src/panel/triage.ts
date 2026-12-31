import { withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  CLUSTERABLE_OCCURRENCE_STATUSES,
  MAX_SUGGESTIONS,
  ROUTE_MAX_STOPS,
  TRIAGE_LIMIT,
  resolveQueueSort,
  type GeoPoint,
  type IconGroup,
  type NearbyQuery,
  type NearbyResponse,
  type TriageQuery,
  type TriageResponse,
  type TriageRow,
} from '@alocidadao/shared';
import { sql } from 'drizzle-orm';
import { occurrenceDepartmentScope, panelDbContext, type PanelIdentity } from './member.js';
import { queueOrderSql } from './queue-order.js';
import {
  currentDueAtSql,
  findScopedOccurrence,
  occurrenceHasRiskSql,
  pendingContestAtSql,
  sqlList,
  statusSinceSql,
} from './occurrences.js';

/** Filtro de "Selecionar próximos" (#13): mesma categoria e secretaria, dentro do raio. */
interface NearFilter {
  location: GeoPoint;
  radiusM: number;
  categoryId: string;
  departmentId: string;
  /** O relato aberto na gaveta: vem sempre primeiro, mesmo com outro no mesmo ponto. */
  originId: string;
}

/**
 * Fila da triagem (W5): as ocorrências em triagem no alcance, da mais antiga para a mais nova
 * pelo `statusSince`, até `TRIAGE_LIMIT` linhas, com o total real. Protocolo e endereço são os
 * da solicitação não cancelada mais antiga. `suggestionCount` conta as sugestões de junção como
 * `findMergeSuggestions` (mesma categoria, no raio, agrupável, com relato, sem par descartado),
 * até `MAX_SUGGESTIONS`, o que o painel do ponto mostra.
 */
export function loadTriage(
  db: Database,
  identity: PanelIdentity,
  query: TriageQuery,
): Promise<TriageResponse> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const { total, items } = await triageRows(tx, identity, query);
    return { total, items: items.map(({ distanceM: _distance, ...row }) => row) };
  });
}

/**
 * "Selecionar próximos" (#13): relatos da triagem da mesma categoria e secretaria do aberto, no
 * raio, do mais perto ao mais longe (ele primeiro), até `ROUTE_MAX_STOPS`. undefined se o aberto
 * estiver fora do alcance; null se ele não estiver mais na triagem.
 */
export function loadNearby(
  db: Database,
  identity: PanelIdentity,
  query: NearbyQuery,
): Promise<NearbyResponse | undefined | null> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const origin = await findScopedOccurrence(tx, identity, query.occurrenceId);
    if (!origin) return undefined;
    if (origin.status !== 'triage') return null;
    const { items } = await triageRows(
      tx,
      identity,
      { onlySuggestions: false },
      {
        location: origin.location,
        radiusM: query.radius,
        categoryId: origin.categoryId,
        departmentId: origin.category.departmentId,
        originId: origin.id,
      },
    );
    return { items: items.map((row) => ({ ...row, distanceM: row.distanceM ?? 0 })) };
  });
}

async function triageRows(
  tx: Transaction,
  identity: PanelIdentity,
  query: TriageQuery,
  near?: NearFilter,
): Promise<{ total: number; items: Array<TriageRow & { distanceM: number | null }> }> {
  const { tenantId } = identity;
  const nearPoint = near
    ? sql`ST_SetSRID(ST_MakePoint(${near.location.lng}, ${near.location.lat}), 4326)::geography`
    : null;
  // O total sai da janela, contada antes do LIMIT. As tabelas `occurrences` e `categories` ficam sem apelido: departmentScope e
  // statusSinceSql se referem a elas pelo nome.
  const result = await tx.execute<{
    occurrence_id: string;
    protocol: string;
    category_id: string;
    category_name: string;
    icon: string | null;
    icon_group: IconGroup;
    address: string | null;
    lat: number;
    lng: number;
    department_id: string;
    department_name: string;
    request_count: number;
    opened_at_ms: number;
    has_risk: boolean;
    suggestion_count: number;
    status_since_ms: number;
    due_at_ms: number | null;
    contested_at_ms: number | null;
    distance_m: number | null;
    total: string;
  }>(sql`
      SELECT triage.*, count(*) OVER () AS total FROM (
        SELECT
          occurrences.id AS occurrence_id,
          oldest.protocol,
          categories.id AS category_id,
          categories.name AS category_name,
          categories.icon,
          categories.icon_group,
          oldest.address,
          ST_Y(occurrences.location)::float8 AS lat,
          ST_X(occurrences.location)::float8 AS lng,
          d.id AS department_id,
          d.name AS department_name,
          oldest.request_count,
          (extract(epoch FROM oldest.opened_at) * 1000)::float8 AS opened_at_ms,
          ${occurrenceHasRiskSql()} AS has_risk,
          nearby.n AS suggestion_count,
          (extract(epoch FROM ${statusSinceSql()}) * 1000)::float8 AS status_since_ms,
          (extract(epoch FROM ${currentDueAtSql()}) * 1000)::float8 AS due_at_ms,
          (extract(epoch FROM ${pendingContestAtSql()}) * 1000)::float8 AS contested_at_ms,
          ${nearPoint ? sql`ST_Distance(occurrences.location::geography, ${nearPoint})::float8` : sql`NULL::float8`} AS distance_m
        FROM occurrences
        JOIN categories
          ON categories.tenant_id = occurrences.tenant_id
          AND categories.id = occurrences.category_id
        JOIN departments d ON d.tenant_id = categories.tenant_id AND d.id = categories.department_id
        CROSS JOIN LATERAL (
          SELECT r.protocol, r.address, r.created_at AS opened_at, count(*) OVER ()::int AS request_count
          FROM requests r
          WHERE r.tenant_id = occurrences.tenant_id
            AND r.occurrence_id = occurrences.id
            AND r.status <> 'cancelled'
          ORDER BY r.created_at, r.id
          LIMIT 1
        ) oldest
        CROSS JOIN LATERAL (
          SELECT count(*)::int AS n
          FROM (
            SELECT 1
            FROM occurrences o
            WHERE o.tenant_id = occurrences.tenant_id
              AND o.category_id = occurrences.category_id
              AND o.id <> occurrences.id
              AND o.status IN (${sqlList(CLUSTERABLE_OCCURRENCE_STATUSES)})
              -- Raio 0 desliga a duplicidade da atividade.
              AND categories.cluster_radius_m > 0
              AND ST_DWithin(
                o.location::geography,
                occurrences.location::geography,
                categories.cluster_radius_m
              )
              AND EXISTS (
                SELECT 1 FROM requests r
                WHERE r.tenant_id = o.tenant_id AND r.occurrence_id = o.id
                  AND r.status <> 'cancelled'
              )
              AND NOT EXISTS (
                SELECT 1 FROM occurrence_separations s
                WHERE s.tenant_id = occurrences.tenant_id
                  AND s.occurrence_a_id = least(occurrences.id, o.id)
                  AND s.occurrence_b_id = greatest(occurrences.id, o.id)
              )
            LIMIT ${MAX_SUGGESTIONS}
          ) found
        ) nearby
        WHERE occurrences.tenant_id = ${tenantId}
          AND occurrences.status = 'triage'
          AND ${query.categoryId ? sql`occurrences.category_id = ${query.categoryId}` : sql`true`}
          AND ${occurrenceDepartmentScope(identity) ?? sql`true`}
          AND ${query.onlySuggestions ? sql`nearby.n > 0` : sql`true`}
          AND ${
            near
              ? sql`occurrences.category_id = ${near.categoryId}
                AND d.id = ${near.departmentId}
                AND ST_DWithin(occurrences.location::geography, ${nearPoint}, ${near.radiusM})`
              : sql`true`
          }
      ) triage
      ORDER BY ${
        near
          ? sql`(occurrence_id = ${near.originId}) DESC, distance_m, occurrence_id`
          : queueOrderSql(resolveQueueSort(query), {
              opened: sql.raw('opened_at_ms'),
              protocol: sql.raw('protocol'),
              id: sql.raw('occurrence_id'),
              due: sql.raw('due_at_ms'),
            })
      }
      LIMIT ${near ? ROUTE_MAX_STOPS : TRIAGE_LIMIT}
    `);
  const rows = result.rows;
  return {
    total: rows.length === 0 ? 0 : Number(rows[0]!.total),
    items: rows.map((row) => ({
      occurrenceId: row.occurrence_id,
      protocol: row.protocol,
      categoryId: row.category_id,
      categoryName: row.category_name,
      icon: row.icon,
      iconGroup: row.icon_group,
      address: row.address,
      location: { lat: Number(row.lat), lng: Number(row.lng) },
      departmentId: row.department_id,
      departmentName: row.department_name,
      requestCount: row.request_count,
      openedAt: new Date(row.opened_at_ms).toISOString(),
      hasRisk: row.has_risk,
      suggestionCount: row.suggestion_count,
      statusSince: new Date(row.status_since_ms).toISOString(),
      dueAt: row.due_at_ms === null ? null : new Date(row.due_at_ms).toISOString(),
      contestedAt:
        row.contested_at_ms === null ? null : new Date(row.contested_at_ms).toISOString(),
      distanceM: row.distance_m === null ? null : Number(row.distance_m),
    })),
  };
}
