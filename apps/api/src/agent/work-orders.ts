import { schema, withContext, type Transaction } from '@alocidadao/db';
import {
  ACTIVE_WORK_ORDER_STATUSES,
  FINAL_REQUEST_STATUSES,
  agentWorkOrderCardSchema,
  agentWorkOrderDetailSchema,
  apiErrorSchema,
  requestOpeningView,
  reworkDetailsSchema,
  type AgentWorkOrderCard,
  type AgentWorkOrderDetail,
} from '@alocidadao/shared';
import { and, asc, desc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../auth/plugin.js';
import { requireTenantMember } from '../auth/tenant-context.js';
import { statusEventAtSql } from '../status-event-time.js';
import type { Storage } from '../storage/s3.js';
import type { AgentDeps } from './routes.js';

const {
  workOrders,
  occurrences,
  requests,
  categories,
  teams,
  departments,
  teamMembers,
  statusEvents,
  photos,
  users,
  routes,
} = schema;

/** Validade dos links das fotos mostradas ao agente. */
const PHOTO_URL_SECONDS = 15 * 60;

const idParams = z.object({ id: z.uuid() });

/** Último evento da atividade para `status`, com o nome de quem o fez (se visível). */
async function lastEventTo(tx: Transaction, workOrderId: string, status: string) {
  const [event] = await tx
    .select({
      actorName: users.name,
      comment: statusEvents.comment,
      details: statusEvents.details,
      at: statusEventAtSql(),
    })
    .from(statusEvents)
    .leftJoin(users, eq(users.id, statusEvents.actorUserId))
    .where(
      and(
        eq(statusEvents.workOrderId, workOrderId),
        eq(statusEvents.toStatus, status),
        // Evento com o mesmo status nos dois lados (prazo, saída do roteiro) não é a entrada nele.
        sql`${statusEvents.fromStatus} is distinct from ${statusEvents.toStatus}`,
      ),
    )
    .orderBy(desc(statusEventAtSql()), desc(statusEvents.id))
    .limit(1);
  return event;
}

/**
 * Contestação que deu origem à atividade (M03): a mais recente antes de ela ser criada, sem outra
 * atividade da ocorrência criada no meio (essa teria sido o retorno; a cancelada não conta). Ids e datas vêm das colunas.
 */
function contestEventSql(
  woId: SQL | typeof workOrders.id,
  occurrenceId: SQL | typeof workOrders.occurrenceId,
  createdAt: SQL | typeof workOrders.createdAt,
) {
  return sql`
    from status_events ce
    join requests cr on cr.id = ce.request_id
    where cr.occurrence_id = ${occurrenceId}
      and ce.from_status = 'awaiting_confirmation' and ce.to_status = 'open'
      and ce.actor_user_id = cr.citizen_id
      and ce.created_at < ${createdAt}
      and not exists (
        select 1 from work_orders cw
        where cw.occurrence_id = ${occurrenceId} and cw.id <> ${woId} and cw.status <> 'cancelled'
          and cw.created_at > ce.created_at and cw.created_at < ${createdAt}
      )`;
}

/**
 * Atividades visíveis ao agente: das equipes de que ele é membro, nos status ativos. `extra`
 * restringe mais (por exemplo, uma atividade só). Roda na prefeitura do contexto.
 */
function selectCards(tx: Transaction, userId: string, extra?: SQL) {
  // Protocolo e endereço vêm da solicitação mais antiga da ocorrência (LATERAL: uma busca
  // por atividade, pelo índice da ocorrência, em vez de varrer as solicitações da prefeitura).
  const firstRequest = tx
    .select({
      protocol: requests.protocol,
      address: requests.address,
      problemName: sql<string | null>`${requests.extra} -> 'problem' ->> 'name'`.as('problem_name'),
    })
    .from(requests)
    .where(eq(requests.occurrenceId, workOrders.occurrenceId))
    .orderBy(asc(requests.createdAt), asc(requests.id))
    .limit(1)
    .as('first_request');

  return tx
    .select({
      id: workOrders.id,
      tenantId: workOrders.tenantId,
      status: workOrders.status,
      occurrenceId: workOrders.occurrenceId,
      protocol: firstRequest.protocol,
      categoryName: categories.name,
      categoryIcon: categories.icon,
      categoryGroup: categories.iconGroup,
      address: firstRequest.address,
      problemName: firstRequest.problemName,
      location: occurrences.location,
      teamName: teams.name,
      departmentName: departments.name,
      dueAt: workOrders.dueAt,
      managerInstructions: workOrders.managerInstructions,
      agentNote: workOrders.agentNote,
      createdAt: workOrders.createdAt,
      contested: sql<boolean>`exists (select 1 ${contestEventSql(workOrders.id, workOrders.occurrenceId, workOrders.createdAt)})`,
      // Roteiro (#13): só da parada que não foi tirada. Posição e total contam as paradas do
      // roteiro ainda nele (sem as tiradas nem as que saíram por cancelamento).
      routeId: routes.id,
      routeName: routes.name,
      routePosition: sql<number | null>`(
        select count(*)::int from work_orders rw
        where rw.tenant_id = ${workOrders.tenantId} and rw.route_id = ${workOrders.routeId}
          and rw.route_removed_at is null and rw.status <> 'cancelled'
          and rw.route_position <= ${workOrders.routePosition}
      )`,
      routeTotal: sql<number | null>`(
        select count(*)::int from work_orders rw
        where rw.tenant_id = ${workOrders.tenantId} and rw.route_id = ${workOrders.routeId}
          and rw.route_removed_at is null and rw.status <> 'cancelled'
      )`,
      reportCount: sql<number>`(
        select count(*)::int from requests r
        where r.occurrence_id = ${workOrders.occurrenceId} and r.status <> 'cancelled'
      )`,
      // Reagendar grava outra atribuição: vale a mais recente. O coalesce segue
      // statusEventAtSql() (status-event-time.ts), com o apelido da subconsulta.
      assignedAt: sql<Date>`coalesce((
        select max(coalesce(e.occurred_at, e.created_at)) from status_events e
        where e.work_order_id = ${workOrders.id} and e.to_status = 'assigned'
      ), ${workOrders.createdAt})`.mapWith(workOrders.createdAt),
      statusChangedAt: sql<Date>`coalesce((
        select max(coalesce(e.occurred_at, e.created_at)) from status_events e
        where e.work_order_id = ${workOrders.id}
      ), ${workOrders.createdAt})`.mapWith(workOrders.createdAt),
    })
    .from(workOrders)
    .innerJoin(
      teamMembers,
      and(eq(teamMembers.teamId, workOrders.teamId), eq(teamMembers.userId, userId)),
    )
    .innerJoin(teams, eq(teams.id, workOrders.teamId))
    .innerJoin(departments, eq(departments.id, teams.departmentId))
    .innerJoin(occurrences, eq(occurrences.id, workOrders.occurrenceId))
    .innerJoinLateral(firstRequest, sql`true`)
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .leftJoin(
      routes,
      and(
        eq(routes.tenantId, workOrders.tenantId),
        eq(routes.id, workOrders.routeId),
        isNull(workOrders.routeRemovedAt),
      ),
    )
    .where(and(inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]), extra))
    .orderBy(asc(workOrders.createdAt), asc(workOrders.id));
}

type CardRow = Awaited<ReturnType<typeof selectCards>>[number];

function toCard(row: CardRow): AgentWorkOrderCard {
  return {
    id: row.id,
    tenantId: row.tenantId,
    status: row.status,
    protocol: row.protocol,
    categoryName: row.categoryName,
    categoryIcon: row.categoryIcon,
    categoryGroup: row.categoryGroup,
    problemName: row.problemName ?? null,
    address: row.address,
    // geometry em modo xy: x = longitude, y = latitude.
    location: { lat: row.location.y, lng: row.location.x },
    teamName: row.teamName,
    reportCount: row.reportCount,
    dueAt: row.dueAt?.toISOString() ?? null,
    assignedAt: row.assignedAt.toISOString(),
    statusChangedAt: row.statusChangedAt.toISOString(),
    route:
      row.routeId && row.routeName
        ? {
            id: row.routeId,
            name: row.routeName,
            position: row.routePosition ?? 1,
            total: row.routeTotal ?? 1,
          }
        : null,
    contested: row.contested,
  };
}

/**
 * Detalhe para o agente. Dos cidadãos só saem o texto e a data de cada relato e as fotos do
 * relato e da contestação: nunca nome, telefone ou e-mail, nem fotos de conclusão.
 */
async function loadDetail(
  tx: Transaction,
  storage: Storage,
  userId: string,
  workOrderId: string,
): Promise<AgentWorkOrderDetail | undefined> {
  const [row] = await selectCards(tx, userId, eq(workOrders.id, workOrderId));
  if (!row) return undefined;

  const reports = await tx
    .select({
      id: requests.id,
      status: requests.status,
      description: requests.description,
      createdAt: requests.createdAt,
      extra: requests.extra,
      anonymous: requests.anonymous,
    })
    .from(requests)
    .where(and(eq(requests.occurrenceId, row.occurrenceId), ne(requests.status, 'cancelled')))
    .orderBy(asc(requests.createdAt), asc(requests.id));

  const photoRows =
    reports.length === 0
      ? []
      : await tx
          .select({
            id: photos.id,
            storageKey: photos.storageKey,
            createdAt: photos.createdAt,
            purpose: photos.purpose,
          })
          .from(photos)
          .where(
            and(
              inArray(
                photos.requestId,
                reports.map((report) => report.id),
              ),
              inArray(photos.purpose, ['report', 'contest']),
            ),
          )
          .orderBy(asc(photos.createdAt), asc(photos.id));

  const assigned = await lastEventTo(tx, row.id, 'assigned');

  let rework: AgentWorkOrderDetail['rework'] = null;
  if (row.status === 'rework_requested') {
    const event = await lastEventTo(tx, row.id, 'rework_requested');
    if (event) {
      const details = reworkDetailsSchema.safeParse(event.details);
      rework = {
        reasons: details.success ? details.data.reasons : [],
        message: event.comment ?? '',
        byName: event.actorName,
        departmentName: event.actorName ? row.departmentName : null,
        at: event.at.toISOString(),
      };
    }
  }

  let contest: AgentWorkOrderDetail['contest'] = null;
  if (row.contested) {
    const found = await tx.execute<{ at: Date | string; comment: string | null }>(
      sql`select ce.created_at as at, ce.comment ${contestEventSql(sql`${row.id}::uuid`, sql`${row.occurrenceId}::uuid`, sql`${row.createdAt.toISOString()}::timestamptz`)} order by ce.created_at desc limit 1`,
    );
    const event = found.rows[0];
    if (event) {
      const at = new Date(event.at);
      // O que a equipe registrou no atendimento contestado (o último concluído antes dela).
      const previous = await tx.execute<{ agent_note: string | null }>(
        sql`select agent_note from work_orders
            where occurrence_id = ${row.occurrenceId} and id <> ${row.id}
              and completed_at is not null and completed_at < ${at.toISOString()}::timestamptz
            order by completed_at desc limit 1`,
      );
      contest = {
        at: at.toISOString(),
        comment: event.comment,
        previousNote: previous.rows[0]?.agent_note ?? null,
      };
    }
  }

  return {
    ...toCard(row),
    managerInstructions: row.managerInstructions,
    assignedBy: assigned?.actorName
      ? { name: assigned.actorName, departmentName: row.departmentName }
      : null,
    reports: reports.map((report) => ({
      description: report.description,
      createdAt: report.createdAt.toISOString(),
      // Problema e respostas da abertura, com o risco; nada que identifique o cidadão.
      ...requestOpeningView(report.extra),
      anonymous: report.anonymous,
    })),
    photos: await Promise.all(
      photoRows.map(async (photo) => ({
        // Id estável: o app guarda a foto por ele para abrir sem internet (#22).
        id: photo.id,
        url: await storage.presignGet(photo.storageKey, PHOTO_URL_SECONDS),
        takenAt: photo.createdAt.toISOString(),
        purpose: photo.purpose === 'contest' ? ('contest' as const) : ('report' as const),
      })),
    ),
    citizenCount: reports.filter((report) => !FINAL_REQUEST_STATUSES.includes(report.status))
      .length,
    rework,
    previousNote: row.agentNote,
    contest,
  };
}

/** Lista e detalhe das atividades do agente. */
export function registerAgentWorkOrderRoutes(
  instance: FastifyInstance,
  { db, storage }: AgentDeps,
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/agent/work-orders',
    {
      preHandler: requireAuth(['app']),
      schema: {
        response: {
          200: z.array(agentWorkOrderCardSchema),
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          503: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!db) return reply.code(503).send({ code: 'database_not_configured' });
      const identity = await requireTenantMember(db, request, reply, ['field_agent']);
      if (!identity) return reply;
      const rows = await withContext(db, identity, (tx) => selectCards(tx, identity.userId));
      return rows.map(toCard);
    },
  );

  app.get(
    '/agent/work-orders/:id',
    {
      preHandler: requireAuth(['app']),
      schema: {
        params: idParams,
        response: {
          200: agentWorkOrderDetailSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
          503: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!db) return reply.code(503).send({ code: 'database_not_configured' });
      const identity = await requireTenantMember(db, request, reply, ['field_agent']);
      if (!identity) return reply;
      if (!storage) return reply.code(503).send({ code: 'storage_not_configured' });
      const detail = await withContext(db, identity, (tx) =>
        loadDetail(tx, storage, identity.userId, request.params.id),
      );
      if (!detail) return reply.code(404).send({ code: 'work_order_not_found' });
      return detail;
    },
  );
}
