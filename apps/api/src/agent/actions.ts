import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  PHOTO_MAX_BYTES,
  apiErrorSchema,
  applyWorkOrderAction,
  distanceMeters,
  workOrderActionInputSchema,
  workOrderActionResultSchema,
  workOrderStatusSchema,
  workOrderUnavailableSchema,
  type WorkOrderActionInput,
  type WorkOrderActionResult,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../auth/plugin.js';
import { requireTenantMember } from '../auth/tenant-context.js';
import { PHOTO_KEY_CONSTRAINT, isUniqueViolation, violatedConstraint } from '../db-errors.js';
import type { Storage } from '../storage/s3.js';
import { triggerFieldWorkflowHook } from '../workflow/engine.js';
import { statusChangedSql, statusEventAtSql } from '../status-event-time.js';
import { resolveFieldTime, type FieldTime } from './field-time.js';
import type { AgentDeps } from './routes.js';

const { workOrders, occurrences, teamMembers, statusEvents, clientActions, photos, fieldReports } =
  schema;

/** Quem age: o agente da sessão e a prefeitura conferida pelo vínculo. */
interface AgentIdentity {
  userId: string;
  tenantId: string;
}

const idParams = z.object({ id: z.uuid() });

/** 422 da foto inválida traz a chave recusada. */
const photoInvalidSchema = apiErrorSchema.extend({ key: z.string().optional() });

/** O que a ação aplicada gravou de hora, para o log. */
interface AppliedFieldTime extends FieldTime {
  receivedAt: Date;
}

type Outcome =
  | { kind: 'ok'; result: WorkOrderActionResult; fieldTime?: AppliedFieldTime }
  | { kind: 'not_found' }
  | { kind: 'client_action_conflict' }
  | { kind: 'photo_already_used' }
  | { kind: 'unavailable'; status: WorkOrderStatus; fieldReportId?: string; duplicate?: boolean }
  | { kind: 'photo_invalid'; key: string }
  | { kind: 'storage_not_configured' };

/** Resposta guardada em `client_actions` quando a ação virou registro de campo (#22). */
const storedConflictSchema = z.object({
  outcome: z.literal('unavailable'),
  status: workOrderStatusSchema,
  fieldReportId: z.uuid(),
});

/**
 * Procura a ação já gravada. Só vale como repetição se for da mesma pessoa, da mesma atividade
 * e do mesmo tipo; qualquer diferença é um conflito (o id foi reutilizado para outra coisa).
 */
async function findStoredAction(
  tx: Transaction,
  input: WorkOrderActionInput,
  workOrderId: string,
  userId: string,
) {
  const [stored] = await tx
    .select({
      response: clientActions.response,
      targetId: clientActions.targetId,
      kind: clientActions.kind,
      userId: clientActions.userId,
    })
    .from(clientActions)
    .where(eq(clientActions.id, input.clientActionId));
  if (!stored) return undefined;
  if (
    stored.targetId !== workOrderId ||
    stored.kind !== `work_order.${input.action}` ||
    stored.userId !== userId
  ) {
    return { kind: 'client_action_conflict' as const };
  }
  // Conflito guardado (#22): a repetição devolve o mesmo 409, com o mesmo registro de campo.
  const conflict = storedConflictSchema.safeParse(stored.response);
  if (conflict.success) {
    return {
      kind: 'unavailable' as const,
      status: conflict.data.status,
      fieldReportId: conflict.data.fieldReportId,
      duplicate: true,
    };
  }
  const parsed = workOrderActionResultSchema.parse(stored.response);
  return { kind: 'ok' as const, result: { ...parsed, duplicate: true } };
}

/** Primeira chave inválida: fora do prefixo da prefeitura, ausente, grande demais ou não JPEG. */
async function checkPhotos(storage: Storage, tenantId: string, keys: string[]) {
  for (const key of keys) {
    if (!key.startsWith(`${tenantId}/`)) return key;
    const head = await storage.head(key);
    if (!head || head.bytes > PHOTO_MAX_BYTES || head.contentType !== 'image/jpeg') return key;
  }
  return undefined;
}

/** `connection` do app mais os dados crus do relógio, guardados para auditoria (#22). */
function fieldConnection(input: WorkOrderActionInput, fieldTime: FieldTime) {
  return {
    ...input.connection,
    deviceOccurredAt: input.occurredAt,
    deviceSentAt: input.sentAt ?? null,
    skewMs: fieldTime.skewMs,
    fieldTimeAdjusted: fieldTime.adjusted,
  };
}

/** A chegada ao servidor: o now() da transação, o mesmo valor de `created_at` nas inserções. */
async function transactionNow(tx: Transaction): Promise<Date> {
  const { rows } = await tx.execute<{ now: string | Date }>(sql`select now() as now`);
  return new Date(rows[0]!.now);
}

/**
 * Guarda o trabalho de campo que chegou depois de a atividade mudar (#22): o registro, as fotos
 * vinculadas a ele e a resposta para a repetição devolver o mesmo 409. Não muda o status; o
 * gatilho do banco avisa o gestor no sino.
 */
async function saveFieldReport(
  tx: Transaction,
  { tenantId, userId }: AgentIdentity,
  order: {
    id: string;
    status: WorkOrderStatus;
    teamId: string;
    occurrenceId: string;
    createdAt: Date;
  },
  input: WorkOrderActionInput,
): Promise<string> {
  // O piso é a criação da atividade, não o último evento: a mudança do gestor (cancelar,
  // reatribuir) costuma ser posterior ao trabalho de campo.
  const fieldTime = resolveFieldTime({
    occurredAt: new Date(input.occurredAt),
    sentAt: input.sentAt ? new Date(input.sentAt) : null,
    receivedAt: await transactionNow(tx),
    previousEventAt: order.createdAt,
  });
  const isImpediment = input.action === 'report_impediment';
  const [report] = await tx
    .insert(fieldReports)
    .values({
      tenantId,
      occurrenceId: order.occurrenceId,
      workOrderId: order.id,
      teamId: order.teamId,
      agentUserId: userId,
      action: input.action,
      note: input.note ?? null,
      impedimentReason: isImpediment ? (input.impedimentReason ?? null) : null,
      occurredAt: fieldTime.at,
      workOrderStatus: order.status,
      location: input.location ?? null,
      connection: fieldConnection(input, fieldTime),
    })
    .returning({ id: fieldReports.id });
  if (input.photoKeys.length > 0) {
    await tx.insert(photos).values(
      input.photoKeys.map((storageKey) => ({
        tenantId,
        workOrderId: order.id,
        fieldReportId: report!.id,
        storageKey,
        uploadedBy: userId,
        review: 'pending' as const,
        purpose: isImpediment ? ('impediment' as const) : ('completion' as const),
      })),
    );
  }
  await tx.insert(clientActions).values({
    id: input.clientActionId,
    tenantId,
    userId,
    kind: `work_order.${input.action}`,
    targetId: order.id,
    response: { outcome: 'unavailable', status: order.status, fieldReportId: report!.id },
  });
  return report!.id;
}

async function applyAction(
  db: Database,
  storage: Storage | undefined,
  identity: AgentIdentity,
  workOrderId: string,
  input: WorkOrderActionInput,
): Promise<Outcome> {
  const { tenantId, userId } = identity;

  // Repetição já gravada responde a resposta guardada antes de olhar o armazenamento: a foto
  // pode ter sumido do bucket depois, e a ação já valeu. Leitura sem trava; a corrida é
  // resolvida pela releitura dentro da transação.
  const replay = await withContext(db, { tenantId, userId }, (tx) =>
    findStoredAction(tx, input, workOrderId, userId),
  );
  if (replay) return replay;

  // As fotos são conferidas no armazenamento antes da transação: assim a chamada de rede
  // não acontece com a atividade travada. O status continua sendo checado lá dentro.
  if (input.photoKeys.length > 0) {
    if (!storage) return { kind: 'storage_not_configured' };
    const bad = await checkPhotos(storage, tenantId, input.photoKeys);
    if (bad !== undefined) return { kind: 'photo_invalid', key: bad };
  }

  return withContext(db, { tenantId, userId }, async (tx): Promise<Outcome> => {
    // Trava a atividade: ações concorrentes sobre ela são serializadas.
    const [order] = await tx
      .select({
        id: workOrders.id,
        status: workOrders.status,
        teamId: workOrders.teamId,
        occurrenceId: workOrders.occurrenceId,
        createdAt: workOrders.createdAt,
        location: occurrences.location,
      })
      .from(workOrders)
      .innerJoin(occurrences, eq(occurrences.id, workOrders.occurrenceId))
      .where(eq(workOrders.id, workOrderId))
      .for('update', { of: workOrders });
    if (!order) return { kind: 'not_found' };

    const [member] = await tx
      .select({ userId: teamMembers.userId })
      .from(teamMembers)
      .where(and(eq(teamMembers.teamId, order.teamId), eq(teamMembers.userId, userId)));
    if (!member) return { kind: 'not_found' };

    // Depois da trava, a leitura enxerga o que a ação concorrente já gravou.
    const stored = await findStoredAction(tx, input, order.id, userId);
    if (stored) return stored;

    const transition = applyWorkOrderAction(order.status, input.action, 'field_agent');
    if (!transition.ok) {
      // A atividade mudou antes de a ação chegar (cancelada, reatribuída, outro colega agiu).
      // Iniciar não traz trabalho a guardar; concluir e impedimento viram registro de campo.
      if (input.action === 'start') return { kind: 'unavailable', status: order.status };
      const fieldReportId = await saveFieldReport(tx, identity, order, input);
      return { kind: 'unavailable', status: order.status, fieldReportId };
    }
    const target = transition.to;

    // Hora do campo (#22): relógio do aparelho corrigido e nunca antes do último evento que
    // mudou o status. O agregado sem group by sempre devolve uma linha (null sem evento).
    const receivedAt = await transactionNow(tx);
    const [previous] = await tx
      .select({
        // max() do drizzle devolve texto: o mapWith converte para Date.
        at: sql<Date | null>`max(${statusEventAtSql()})`.mapWith(statusEvents.createdAt),
      })
      .from(statusEvents)
      .where(and(eq(statusEvents.workOrderId, order.id), statusChangedSql()));
    const fieldTime = resolveFieldTime({
      occurredAt: new Date(input.occurredAt),
      sentAt: input.sentAt ? new Date(input.sentAt) : null,
      receivedAt,
      previousEventAt: previous?.at ?? null,
    });

    const isComplete = input.action === 'complete';
    const isImpediment = input.action === 'report_impediment';
    await tx
      .update(workOrders)
      .set({
        status: target,
        updatedAt: receivedAt,
        ...(isComplete ? { agentNote: input.note ?? null, completedAt: fieldTime.at } : {}),
        ...(isImpediment ? { impedimentReason: input.impedimentReason ?? null } : {}),
      })
      .where(eq(workOrders.id, order.id));
    if (input.photoKeys.length > 0) {
      // As fotos da atividade só chegam ao cidadão depois da revisão do gestor.
      await tx.insert(photos).values(
        input.photoKeys.map((storageKey) => ({
          tenantId,
          workOrderId: order.id,
          storageKey,
          uploadedBy: userId,
          review: 'pending' as const,
          purpose: isImpediment ? ('impediment' as const) : ('completion' as const),
        })),
      );
    }
    // geometry em modo xy: x = longitude, y = latitude.
    const site = { lat: order.location.y, lng: order.location.x };
    const distanceM = input.location ? Math.round(distanceMeters(input.location, site)) : null;
    await tx.insert(statusEvents).values({
      tenantId,
      occurrenceId: order.occurrenceId,
      workOrderId: order.id,
      fromStatus: order.status,
      toStatus: target,
      actorUserId: userId,
      comment: input.note ?? null,
      occurredAt: fieldTime.at,
      // Dados crus do relógio guardados para auditoria; created_at continua sendo a chegada.
      connection: fieldConnection(input, fieldTime),
      details: {
        ...(isImpediment ? { reason: input.impedimentReason } : {}),
        location: input.location,
        distanceM,
      },
    });
    if (isComplete || isImpediment) {
      await triggerFieldWorkflowHook(tx, {
        tenantId,
        occurrenceId: order.occurrenceId,
        trigger: isComplete ? 'field_complete' : 'field_impediment',
        actorUserId: userId,
        comment: isImpediment
          ? (input.impedimentReason ?? input.note ?? null)
          : (input.note ?? null),
      });
    }
    const result: WorkOrderActionResult = {
      workOrderId: order.id,
      status: target,
      duplicate: false,
    };
    await tx.insert(clientActions).values({
      id: input.clientActionId,
      tenantId,
      userId,
      kind: `work_order.${input.action}`,
      targetId: order.id,
      response: result,
    });
    return { kind: 'ok', result, fieldTime: { ...fieldTime, receivedAt } };
  });
}

/** Releitura depois de uma violação de unicidade: outro envio gravou primeiro? */
async function afterUniqueViolation(
  db: Database,
  identity: AgentIdentity,
  workOrderId: string,
  input: WorkOrderActionInput,
  error: unknown,
): Promise<Outcome> {
  // Outra requisição com o mesmo clientActionId gravou primeiro: devolve a resposta dela.
  const stored = await withContext(db, identity, (tx) =>
    findStoredAction(tx, input, workOrderId, identity.userId),
  );
  if (stored) return stored;
  if (violatedConstraint(error) === PHOTO_KEY_CONSTRAINT) return { kind: 'photo_already_used' };
  // O id já foi usado em outra prefeitura (invisível aqui): conflito.
  return { kind: 'client_action_conflict' };
}

/** Iniciar, concluir e relatar impedimento, online ou vindos da fila offline. */
export function registerAgentActionRoutes(instance: FastifyInstance, { db, storage }: AgentDeps) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/agent/work-orders/:id/actions',
    {
      preHandler: requireAuth(['app']),
      schema: {
        params: idParams,
        body: workOrderActionInputSchema,
        response: {
          200: workOrderActionResultSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
          409: workOrderUnavailableSchema,
          422: photoInvalidSchema,
          503: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      if (!db) return reply.code(503).send({ code: 'database_not_configured' });
      const identity = await requireTenantMember(db, request, reply, ['field_agent']);
      if (!identity) return reply;
      const { id } = request.params;
      const input = request.body;

      let outcome: Outcome;
      try {
        outcome = await applyAction(db, storage, identity, id, input);
      } catch (error) {
        if (!isUniqueViolation(error)) throw error;
        outcome = await afterUniqueViolation(db, identity, id, input, error);
      }

      switch (outcome.kind) {
        case 'ok':
          if (outcome.fieldTime) {
            const { at, adjusted, skewMs, receivedAt } = outcome.fieldTime;
            request.log.info(
              {
                workOrderId: id,
                action: input.action,
                skewMs,
                fieldTimeAdjusted: adjusted,
                sentOffline: input.connection.sentOffline,
                delayMs: receivedAt.getTime() - at.getTime(),
              },
              'ação de campo aplicada',
            );
          }
          return outcome.result;
        case 'not_found':
          return reply.code(404).send({ code: 'work_order_not_found' });
        case 'client_action_conflict':
          return reply.code(409).send({ code: 'client_action_conflict' });
        case 'photo_already_used':
          return reply.code(409).send({ code: 'photo_already_used' });
        case 'unavailable':
          if (outcome.fieldReportId && !outcome.duplicate) {
            request.log.warn(
              {
                workOrderId: id,
                action: input.action,
                workOrderStatus: outcome.status,
                fieldReportId: outcome.fieldReportId,
              },
              'registro de campo após mudança',
            );
          }
          return reply.code(409).send({
            code: 'work_order_unavailable',
            status: outcome.status,
            ...(outcome.fieldReportId ? { fieldReportId: outcome.fieldReportId } : {}),
          });
        case 'photo_invalid':
          return reply.code(422).send({ code: 'photo_invalid', key: outcome.key });
        case 'storage_not_configured':
          return reply.code(503).send({ code: 'storage_not_configured' });
      }
    },
  );
}
