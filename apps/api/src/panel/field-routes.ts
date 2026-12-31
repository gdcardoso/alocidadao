import { schema, type Database, type Transaction } from '@alocidadao/db';
import { MERGE_SUGGESTION_PENDING, hasPendingMergeSuggestion } from './merge-guard.js';
import {
  applyOccurrenceAction,
  deriveStopState,
  routeProgress,
  type CreateRouteBody,
  type CreateRouteResponse,
  type ReorderRouteBody,
  type RouteDetail,
  type RouteListQuery,
  type RouteListResponse,
  type RouteRow,
  type RouteStop,
  type RouteUnavailableStop,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import { and, eq, inArray, isNull, or, sql, type SQL } from 'drizzle-orm';
import { panelTransitionTarget } from '../workflow/panel-target.js';
import {
  assignInTx,
  dueAtFor,
  findActiveWorkOrder,
  findEligibleTeam,
  lockOccurrence,
  Refusal,
  run,
  runOrRefuse,
} from './actions.js';
import { occurrenceDepartmentScope, type PanelIdentity } from './member.js';
import { firstAddressSql, occurrenceHasRiskSql, todayInSaoPaulo } from './occurrences.js';

const {
  categories,
  departments,
  occurrenceStepEvents,
  occurrenceWorkflows,
  occurrences,
  routes,
  statusEvents,
  teams,
  users,
  workOrders,
} = schema;

/** Recusa das rotas de roteiro (#13): o status HTTP, o código e, no 409, as paradas. */
export type FieldRouteError =
  | { status: 404; code: 'route_not_found' | 'work_order_not_found' }
  | { status: 409; code: 'route_stops_unavailable'; unavailable: RouteUnavailableStop[] }
  | { status: 409; code: 'route_stop_not_pending' }
  | {
      status: 422;
      code:
        | 'route_mixed_departments'
        | 'team_not_eligible'
        | 'due_date_in_past'
        | 'route_order_invalid';
    };

export type FieldRouteResult<T> = { ok: T } | { error: FieldRouteError };

/**
 * Secretaria para onde "atribuir" leva a ocorrência da Triagem: a da etapa de destino; sem
 * workflow, a da etapa atual e, por fim, a da categoria (a mesma regra de `assignInTx`).
 */
async function assignDepartment(
  tx: Transaction,
  identity: PanelIdentity,
  occurrence: { id: string; category: { departmentId: string } },
): Promise<string> {
  const target = await panelTransitionTarget(tx, identity.tenantId, occurrence.id, 'atribuir');
  if (target) return target.departmentId;
  const [instance] = await tx
    .select({ departmentId: occurrenceWorkflows.currentDepartmentId })
    .from(occurrenceWorkflows)
    .where(
      and(
        eq(occurrenceWorkflows.tenantId, identity.tenantId),
        eq(occurrenceWorkflows.occurrenceId, occurrence.id),
        isNull(occurrenceWorkflows.closedAt),
      ),
    )
    .limit(1);
  return instance?.departmentId ?? occurrence.category.departmentId;
}

/**
 * Cria o roteiro e atribui todas as paradas numa transação só (RF-09/RF-10): trava as ocorrências
 * em ordem de id (dois roteiros concorrentes não se travam um ao outro), confere que todas seguem na
 * Triagem e vão para a mesma secretaria, e só então grava. Qualquer parada indisponível recusa tudo,
 * com a lista delas. No fim, uma push "Novo roteiro" por agente da equipe.
 */
export function createRoute(
  db: Database,
  identity: PanelIdentity,
  body: CreateRouteBody,
): Promise<FieldRouteResult<CreateRouteResponse>> {
  return runOrRefuse<FieldRouteError, CreateRouteResponse>(db, identity, async (tx) => {
    const unavailable: RouteUnavailableStop[] = [];
    const targetDepartments = new Set<string>();
    for (const occurrenceId of body.stops.toSorted()) {
      const occurrence = await lockOccurrence(tx, identity, occurrenceId);
      if (!occurrence) {
        unavailable.push({ occurrenceId, code: 'occurrence_not_found' });
        continue;
      }
      if (
        (await findActiveWorkOrder(tx, occurrence.id)) ||
        !applyOccurrenceAction(occurrence.status, 'assign', identity.role).ok
      ) {
        unavailable.push({ occurrenceId, code: 'occurrence_unavailable' });
        continue;
      }
      // Relato parecido sem decisão (#50): a parada impede o roteiro, com o motivo.
      if (await hasPendingMergeSuggestion(tx, occurrence.id)) {
        unavailable.push({ occurrenceId, code: MERGE_SUGGESTION_PENDING });
        continue;
      }
      targetDepartments.add(await assignDepartment(tx, identity, occurrence));
    }
    if (unavailable.length > 0) {
      throw new Refusal({ status: 409, code: 'route_stops_unavailable', unavailable });
    }
    if (targetDepartments.size !== 1) {
      throw new Refusal({ status: 422, code: 'route_mixed_departments' });
    }
    const [departmentId] = targetDepartments;
    const team = await findEligibleTeam(tx, identity, body.teamId, departmentId!);
    if (!team) throw new Refusal({ status: 422, code: 'team_not_eligible' });
    if (body.dueDate < todayInSaoPaulo()) {
      throw new Refusal({ status: 422, code: 'due_date_in_past' });
    }

    const [route] = await tx
      .insert(routes)
      .values({
        tenantId: identity.tenantId,
        name: body.name,
        departmentId: departmentId!,
        teamId: team.id,
        dueAt: dueAtFor(body.dueDate),
        instructions: body.instructions,
        createdBy: identity.userId,
      })
      .returning({ id: routes.id });
    const routeId = route!.id;

    const workOrderIds: string[] = [];
    for (const [index, occurrenceId] of body.stops.entries()) {
      const result = await assignInTx(
        tx,
        identity,
        occurrenceId,
        { teamId: team.id, dueDate: body.dueDate, instructions: body.instructions },
        { id: routeId, name: body.name, position: index + 1 },
      );
      // Já conferidas sob trava: só por defesa, uma recusa aqui desfaz o roteiro inteiro.
      if ('error' in result) {
        throw new Refusal({
          status: 409,
          code: 'route_stops_unavailable',
          unavailable: [{ occurrenceId, code: result.error.code }],
        });
      }
      workOrderIds.push(result.ok.workOrderId);
    }

    await tx.execute(sql`SELECT notify_route_assigned(${routeId})`);
    return { routeId, workOrderIds };
  });
}

/**
 * Quem vê e ajusta o roteiro: o Admin e o modo suporte (sem recorte), os gestores da secretaria do
 * roteiro e quem o criou (a central que montou um roteiro de Obras acompanha o que mandou).
 */
function routeVisible({ departmentIds, userId }: PanelIdentity): SQL | undefined {
  if (departmentIds === null) return undefined;
  if (departmentIds.length === 0) return eq(routes.createdBy, userId);
  return or(eq(routes.createdBy, userId), inArray(routes.departmentId, departmentIds));
}

/** Teto da lista: os roteiros mais recentes primeiro. */
const ROUTE_LIST_LIMIT = 100;

async function routeHeaders(tx: Transaction, identity: PanelIdentity, where?: SQL) {
  return tx
    .select({
      id: routes.id,
      name: routes.name,
      teamId: routes.teamId,
      teamName: teams.name,
      departmentId: routes.departmentId,
      departmentName: departments.name,
      dueAt: routes.dueAt,
      createdAt: routes.createdAt,
      createdByName: users.name,
      instructions: routes.instructions,
    })
    .from(routes)
    .innerJoin(teams, and(eq(teams.tenantId, routes.tenantId), eq(teams.id, routes.teamId)))
    .innerJoin(
      departments,
      and(eq(departments.tenantId, routes.tenantId), eq(departments.id, routes.departmentId)),
    )
    .innerJoin(users, eq(users.id, routes.createdBy))
    .where(and(eq(routes.tenantId, identity.tenantId), routeVisible(identity), where))
    .orderBy(sql`${routes.createdAt} desc`, routes.id);
}

type RouteHeader = Awaited<ReturnType<typeof routeHeaders>>[number];

/** Paradas dos roteiros dados, com o estado calculado, na ordem do roteiro (as tiradas por último). */
async function routeStops(tx: Transaction, identity: PanelIdentity, routeIds: string[]) {
  if (routeIds.length === 0) return [];
  const scope = occurrenceDepartmentScope(identity);
  const rows = await tx
    .select({
      routeId: workOrders.routeId,
      position: workOrders.routePosition,
      removedAt: workOrders.routeRemovedAt,
      status: workOrders.status,
      workOrderId: workOrders.id,
      occurrenceId: workOrders.occurrenceId,
      protocol: sql<string>`(
        select rp.protocol from requests rp
        where rp.tenant_id = ${occurrences.tenantId} and rp.occurrence_id = ${occurrences.id}
        order by rp.created_at, rp.id
        limit 1
      )`,
      categoryName: categories.name,
      icon: categories.icon,
      iconGroup: categories.iconGroup,
      address: firstAddressSql(),
      lat: sql<number>`ST_Y(${occurrences.location})::float8`,
      lng: sql<number>`ST_X(${occurrences.location})::float8`,
      hasRisk: occurrenceHasRiskSql(),
      // Por que saiu: o comentário do cancelamento (reatribuída, recusada, reclassificada).
      leftReason: sql<string | null>`(
        select se.comment from status_events se
        where se.tenant_id = ${workOrders.tenantId}
          and se.work_order_id = ${workOrders.id}
          and se.to_status = 'cancelled'
        order by se.created_at desc, se.id desc
        limit 1
      )`,
      canOpen: scope ? sql<boolean>`coalesce((${scope}), false)` : sql<boolean>`true`,
    })
    .from(workOrders)
    .innerJoin(
      occurrences,
      and(
        eq(occurrences.tenantId, workOrders.tenantId),
        eq(occurrences.id, workOrders.occurrenceId),
      ),
    )
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .where(and(eq(workOrders.tenantId, identity.tenantId), inArray(workOrders.routeId, routeIds)))
    .orderBy(
      sql`${workOrders.routeRemovedAt} nulls first`,
      workOrders.routePosition,
      workOrders.id,
    );
  return rows.map((row) => {
    const state = deriveStopState(row.status as WorkOrderStatus, row.removedAt);
    const stop: RouteStop = {
      position: row.position!,
      occurrenceId: row.occurrenceId,
      workOrderId: row.workOrderId,
      protocol: row.protocol,
      categoryName: row.categoryName,
      icon: row.icon,
      iconGroup: row.iconGroup,
      address: row.address,
      location: { lat: row.lat, lng: row.lng },
      hasRisk: row.hasRisk,
      state,
      leftReason: state === 'left' ? row.leftReason : null,
      canOpen: row.canOpen,
    };
    return { routeId: row.routeId!, stop };
  });
}

function toRow(header: RouteHeader, stops: RouteStop[]): RouteRow {
  const progress = routeProgress(stops.map((stop) => stop.state));
  return {
    id: header.id,
    name: header.name,
    teamId: header.teamId,
    teamName: header.teamName,
    departmentId: header.departmentId,
    departmentName: header.departmentName,
    dueAt: header.dueAt.toISOString(),
    createdAt: header.createdAt.toISOString(),
    createdByName: header.createdByName,
    ...progress,
    hasRisk: stops.some(
      (stop) => stop.hasRisk && stop.state !== 'left' && stop.state !== 'removed',
    ),
  };
}

/**
 * Contagem das paradas na consulta, a mesma regra de `deriveStopState`: tirada ou cancelada saiu;
 * impedida; aguardando revisão ou concluída está feita; as demais ativas estão pendentes.
 */
const STOP_COUNTS = {
  done: sql<number>`count(*) filter (where ${workOrders.routeRemovedAt} is null and ${workOrders.status} in ('awaiting_review', 'completed'))::int`,
  pending: sql<number>`count(*) filter (where ${workOrders.routeRemovedAt} is null and ${workOrders.status} in ('assigned', 'in_execution', 'rework_requested'))::int`,
  impeded: sql<number>`count(*) filter (where ${workOrders.routeRemovedAt} is null and ${workOrders.status} = 'impeded')::int`,
  left: sql<number>`count(${workOrders.id}) filter (where ${workOrders.routeRemovedAt} is not null or ${workOrders.status} = 'cancelled')::int`,
};

/**
 * Roteiros abertos (com parada pendente) ou encerrados, visíveis a quem pede (RF-14): contados,
 * filtrados e cortados no banco, os mais recentes primeiro.
 */
export function listRoutes(
  db: Database,
  identity: PanelIdentity,
  query: RouteListQuery,
): Promise<RouteListResponse> {
  return run(db, identity, async (tx) => {
    const rows = await tx
      .select({
        id: routes.id,
        name: routes.name,
        teamId: routes.teamId,
        teamName: teams.name,
        departmentId: routes.departmentId,
        departmentName: departments.name,
        dueAt: routes.dueAt,
        createdAt: routes.createdAt,
        createdByName: users.name,
        ...STOP_COUNTS,
        // Alguma parada ainda no roteiro (não tirada nem cancelada) com relato de risco (#11).
        hasRisk: sql<boolean>`coalesce(bool_or(
          ${workOrders.routeRemovedAt} is null
          and ${workOrders.status} <> 'cancelled'
          and exists (
            select 1 from requests rr
            where rr.tenant_id = ${workOrders.tenantId}
              and rr.occurrence_id = ${workOrders.occurrenceId}
              and rr.status <> 'cancelled'
              and rr.has_risk
          )
        ), false)`,
      })
      .from(routes)
      .innerJoin(teams, and(eq(teams.tenantId, routes.tenantId), eq(teams.id, routes.teamId)))
      .innerJoin(
        departments,
        and(eq(departments.tenantId, routes.tenantId), eq(departments.id, routes.departmentId)),
      )
      .innerJoin(users, eq(users.id, routes.createdBy))
      .leftJoin(
        workOrders,
        and(eq(workOrders.tenantId, routes.tenantId), eq(workOrders.routeId, routes.id)),
      )
      .where(and(eq(routes.tenantId, identity.tenantId), routeVisible(identity)))
      .groupBy(routes.id, teams.name, departments.name, users.name)
      .having(
        query.state === 'closed'
          ? sql`${STOP_COUNTS.pending} = 0`
          : sql`${STOP_COUNTS.pending} > 0`,
      )
      .orderBy(sql`${routes.createdAt} desc`, routes.id)
      .limit(ROUTE_LIST_LIMIT);
    return {
      items: rows.map((row) => ({
        ...row,
        dueAt: row.dueAt.toISOString(),
        createdAt: row.createdAt.toISOString(),
        total: row.done + row.pending + row.impeded,
        closed: row.pending === 0,
      })),
    };
  });
}

async function detailInTx(
  tx: Transaction,
  identity: PanelIdentity,
  routeId: string,
): Promise<RouteDetail | null> {
  const [header] = await routeHeaders(tx, identity, eq(routes.id, routeId));
  if (!header) return null;
  const stops = (await routeStops(tx, identity, [routeId])).map((row) => row.stop);
  return { ...toRow(header, stops), instructions: header.instructions, stops };
}

/** Detalhe do roteiro com as paradas; `null` se não existe ou não é visível (404). */
export function loadRoute(
  db: Database,
  identity: PanelIdentity,
  routeId: string,
): Promise<RouteDetail | null> {
  return run(db, identity, (tx) => detailInTx(tx, identity, routeId));
}

/** Paradas do roteiro (não tiradas), travadas em ordem de id. `null` se o roteiro não é visível. */
async function lockRouteStops(tx: Transaction, identity: PanelIdentity, routeId: string) {
  const [route] = await tx
    .select({ id: routes.id, name: routes.name })
    .from(routes)
    .where(
      and(eq(routes.tenantId, identity.tenantId), eq(routes.id, routeId), routeVisible(identity)),
    );
  if (!route) return null;
  const stops = await tx
    .select({
      id: workOrders.id,
      status: workOrders.status,
      position: workOrders.routePosition,
      occurrenceId: workOrders.occurrenceId,
    })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.tenantId, identity.tenantId),
        eq(workOrders.routeId, routeId),
        isNull(workOrders.routeRemovedAt),
      ),
    )
    .orderBy(workOrders.id)
    .for('update');
  const pending = stops.filter(
    (stop) => deriveStopState(stop.status as WorkOrderStatus, null) === 'pending',
  );
  return { route, stops, pending };
}

/**
 * Nova ordem das paradas pendentes (RF-16): elas trocam entre si as posições que já ocupavam; as
 * concluídas, impedidas e as que saíram ficam onde estão. O corpo precisa trazer exatamente as
 * pendentes: uma a mais, a menos ou de fora do roteiro (a tela estava velha) recusa com 422.
 */
export function reorderRoute(
  db: Database,
  identity: PanelIdentity,
  routeId: string,
  body: ReorderRouteBody,
): Promise<FieldRouteResult<RouteDetail>> {
  return runOrRefuse<FieldRouteError, RouteDetail>(db, identity, async (tx) => {
    const locked = await lockRouteStops(tx, identity, routeId);
    if (!locked) throw new Refusal({ status: 404, code: 'route_not_found' });
    const pendingIds = new Set(locked.pending.map((stop) => stop.id));
    if (
      body.workOrderIds.length !== pendingIds.size ||
      body.workOrderIds.some((id) => !pendingIds.has(id))
    ) {
      throw new Refusal({ status: 422, code: 'route_order_invalid' });
    }
    const slots = locked.pending.map((stop) => stop.position!).toSorted((a, b) => a - b);
    const now = new Date();
    for (const [index, id] of body.workOrderIds.entries()) {
      await tx
        .update(workOrders)
        .set({ routePosition: slots[index]!, updatedAt: now })
        .where(and(eq(workOrders.tenantId, identity.tenantId), eq(workOrders.id, id)));
    }
    return (await detailInTx(tx, identity, routeId))!;
  });
}

/**
 * Tira uma parada pendente do roteiro (RF-17): a atividade segue ativa, com a mesma equipe e o
 * mesmo prazo, agora avulsa. Fica no histórico da atividade e do workflow.
 */
export function removeRouteStop(
  db: Database,
  identity: PanelIdentity,
  routeId: string,
  workOrderId: string,
): Promise<FieldRouteResult<RouteDetail>> {
  return runOrRefuse<FieldRouteError, RouteDetail>(db, identity, async (tx) => {
    // Trava as atividades do roteiro (ordem de id) e depois a ocorrência: a mesma ordem da ação do
    // agente (atividade → ocorrência), a concorrência mais provável durante o roteiro.
    const [target] = await tx
      .select({ occurrenceId: workOrders.occurrenceId, removedAt: workOrders.routeRemovedAt })
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, identity.tenantId),
          eq(workOrders.id, workOrderId),
          eq(workOrders.routeId, routeId),
        ),
      );
    const locked = await lockRouteStops(tx, identity, routeId);
    if (!locked) throw new Refusal({ status: 404, code: 'route_not_found' });
    if (target) {
      await tx
        .select({ id: occurrences.id })
        .from(occurrences)
        .where(
          and(eq(occurrences.tenantId, identity.tenantId), eq(occurrences.id, target.occurrenceId)),
        )
        .for('update');
    }
    if (target?.removedAt) throw new Refusal({ status: 409, code: 'route_stop_not_pending' });
    const stop = locked.stops.find((row) => row.id === workOrderId);
    if (!stop) throw new Refusal({ status: 404, code: 'work_order_not_found' });
    if (!locked.pending.some((row) => row.id === workOrderId)) {
      throw new Refusal({ status: 409, code: 'route_stop_not_pending' });
    }
    await tx
      .update(workOrders)
      .set({ routeRemovedAt: new Date(), updatedAt: new Date() })
      .where(and(eq(workOrders.tenantId, identity.tenantId), eq(workOrders.id, workOrderId)));
    const marker = { routeRemoved: { id: locked.route.id, name: locked.route.name } };
    const comment = `Tirada do roteiro ${locked.route.name}`;
    // Mesmo status nos dois lados: o evento só registra a saída do roteiro.
    await tx.insert(statusEvents).values({
      tenantId: identity.tenantId,
      occurrenceId: stop.occurrenceId,
      workOrderId,
      fromStatus: stop.status,
      toStatus: stop.status,
      actorUserId: identity.userId,
      comment,
      details: marker,
    });
    const [instance] = await tx
      .select({
        id: occurrenceWorkflows.id,
        stepId: occurrenceWorkflows.currentStepId,
        departmentId: occurrenceWorkflows.currentDepartmentId,
      })
      .from(occurrenceWorkflows)
      .where(
        and(
          eq(occurrenceWorkflows.tenantId, identity.tenantId),
          eq(occurrenceWorkflows.occurrenceId, stop.occurrenceId),
          isNull(occurrenceWorkflows.closedAt),
        ),
      )
      .limit(1);
    if (instance) {
      await tx.insert(occurrenceStepEvents).values({
        tenantId: identity.tenantId,
        instanceId: instance.id,
        occurrenceId: stop.occurrenceId,
        fromStepId: instance.stepId,
        toStepId: instance.stepId,
        fromDepartmentId: instance.departmentId,
        toDepartmentId: instance.departmentId,
        eventKind: 'route_removed',
        actorUserId: identity.userId,
        comment,
        visibleToCitizen: false,
        details: marker,
      });
    }
    return (await detailInTx(tx, identity, routeId))!;
  });
}
