import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  ACTIVE_WORK_ORDER_STATUSES,
  ANONYMOUS_CITIZEN_LABEL,
  FINAL_REQUEST_STATUSES,
  PUBLIC_STATUS_TO_OCCURRENCE_STATUS,
  STATION_QUEUE_LIMIT,
  TRANSITION_REASON_MIN,
  applyWorkOrderAction,
  type AvailableWorkflowTransition,
  type IconGroup,
  type OccurrenceStatus,
  type OccurrenceStepEventRow,
  type OccurrenceWorkflow,
  type PanelWorkflowReadOnly,
  type ReclassifyBody,
  type ReclassifyResponse,
  type RequestStatus,
  type StationQueueQuery,
  type StationQueueResponse,
  type TransitionRequirements,
  type WorkOrderStatus,
  type WorkflowStepType,
  type WorkflowTransitionActor,
  type WorkflowTransitionBody,
  type WorkflowTransitionResponse,
  type WorkflowTransitionTrigger,
  type PanelTransitionKey,
  resolveQueueSort,
} from '@alocidadao/shared';
import { queueOrderSql } from '../panel/queue-order.js';
import { and, asc, desc, eq, inArray, isNull, ne, sql, type SQL } from 'drizzle-orm';
import { panelDbContext, type PanelIdentity } from '../panel/member.js';
import { MERGE_SUGGESTION_PENDING, hasPendingMergeSuggestion } from '../panel/merge-guard.js';
import { occurrenceHasRiskSql } from '../panel/occurrences.js';
import { isTransitionPhotoKey, type Storage } from '../storage/s3.js';

const {
  categories,
  departments,
  occurrenceStepEvents,
  occurrenceWorkflows,
  occurrences,
  photos,
  requests,
  statusEvents,
  teams,
  workOrders,
  workflowSteps,
  workflowTransitions,
  workflowVersions,
  workflows,
} = schema;

const DAY_MS = 24 * 60 * 60 * 1000;
const SAO_PAULO_TIME_ZONE = 'America/Sao_Paulo';

const todayInSaoPaulo = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat('en-CA', { timeZone: SAO_PAULO_TIME_ZONE }).format(now);

const dueAtFor = (date: string) => new Date(`${date}T23:59:59-03:00`);

const sqlList = (values: readonly string[]): SQL =>
  sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  );

/**
 * Equipe ativa da secretaria; FOR SHARE pelo mesmo motivo de `findEligibleTeam` (a troca de
 * secretaria e a desativação travam a equipe com FOR UPDATE antes de contar as OS ativas).
 */
async function findStationTeam(
  tx: Transaction,
  tenantId: string,
  teamId: string,
  departmentId: string,
) {
  const [team] = await tx
    .select({ id: teams.id, name: teams.name })
    .from(teams)
    .where(
      and(
        eq(teams.tenantId, tenantId),
        eq(teams.id, teamId),
        eq(teams.departmentId, departmentId),
        eq(teams.active, true),
      ),
    )
    .limit(1)
    .for('share');
  return team;
}

const stepDueAtFrom = (
  now: Date,
  slaDays: number | null,
  stepType: WorkflowStepType,
): Date | null =>
  stepType === 'final' || slaDays === null ? null : new Date(now.getTime() + slaDays * DAY_MS);

export type WorkflowEngineError = {
  error:
    | {
        status: 403;
        code: 'forbidden_transition';
      }
    | {
        status: 404;
        code: 'occurrence_not_found' | 'station_not_found' | 'workflow_not_found';
      }
    | {
        status: 409;
        code: 'occurrence_unavailable' | 'transition_not_available' | 'merge_suggestion_pending';
      }
    | {
        status: 422;
        code:
          | 'reason_required'
          | 'comment_required'
          | 'photo_required'
          | 'team_not_eligible'
          | 'due_date_required'
          | 'due_date_in_past'
          | 'photo_not_found'
          | 'category_unavailable'
          | 'same_category';
      }
    | { status: 503; code: 'storage_not_configured' | 'storage_unavailable' };
};

/** Espera máxima pelo HEAD de cada foto de transição. */
const TRANSITION_PHOTO_HEAD_TIMEOUT_MS = 5_000;

/** Chave gravada por outra transição entre a checagem e o INSERT: desfaz a transação inteira. */
class TransitionPhotoTakenError extends Error {}

/** Validade dos links das fotos de transição no histórico. */
const TRANSITION_PHOTO_URL_SECONDS = 15 * 60;

export type WorkflowEngineResult<T> = { ok: T } | WorkflowEngineError;

const fail = (error: WorkflowEngineError['error']): WorkflowEngineError => ({ error });

/**
 * Resolve o workflow publicado que rege a categoria: o `categories.workflow_id` (se tiver versão
 * publicada) ou o workflow padrão (`is_default = true`) da prefeitura.
 */
export async function resolvePublishedVersionForCategory(
  tx: Transaction,
  tenantId: string,
  categoryId: string,
): Promise<{
  workflowId: string;
  versionId: string;
  categoryDepartmentId: string;
}> {
  const [cat] = await tx
    .select({
      departmentId: categories.departmentId,
      workflowId: categories.workflowId,
    })
    .from(categories)
    .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)))
    .limit(1);
  if (!cat) {
    throw new Error(`Categoria ${categoryId} não encontrada na prefeitura ${tenantId}`);
  }

  if (cat.workflowId) {
    const [published] = await tx
      .select({ id: workflowVersions.id, workflowId: workflowVersions.workflowId })
      .from(workflowVersions)
      .where(
        and(
          eq(workflowVersions.tenantId, tenantId),
          eq(workflowVersions.workflowId, cat.workflowId),
          eq(workflowVersions.status, 'published'),
        ),
      )
      .limit(1);
    if (published) {
      return {
        workflowId: published.workflowId,
        versionId: published.id,
        categoryDepartmentId: cat.departmentId,
      };
    }
  }

  const [def] = await tx
    .select({ id: workflowVersions.id, workflowId: workflowVersions.workflowId })
    .from(workflowVersions)
    .innerJoin(
      workflows,
      and(
        eq(workflows.tenantId, workflowVersions.tenantId),
        eq(workflows.id, workflowVersions.workflowId),
      ),
    )
    .where(
      and(
        eq(workflows.tenantId, tenantId),
        eq(workflows.isDefault, true),
        eq(workflowVersions.status, 'published'),
      ),
    )
    .limit(1);
  if (!def) {
    throw new Error(`Prefeitura ${tenantId} sem workflow padrão publicado`);
  }
  return {
    workflowId: def.workflowId,
    versionId: def.id,
    categoryDepartmentId: cat.departmentId,
  };
}

/**
 * Inicia a instância de workflow de uma ocorrência nova na etapa inicial da versão publicada
 * da categoria (ou workflow padrão).
 */
export async function startOccurrenceWorkflow(
  tx: Transaction,
  input: {
    tenantId: string;
    occurrenceId: string;
    categoryId: string;
    actorUserId?: string | null;
    eventKind?: 'enter' | 'reclassify';
    fromStepId?: string | null;
    fromDepartmentId?: string | null;
    comment?: string | null;
    details?: Record<string, unknown> | null;
  },
) {
  const { workflowId, versionId, categoryDepartmentId } = await resolvePublishedVersionForCategory(
    tx,
    input.tenantId,
    input.categoryId,
  );
  const [initialStep] = await tx
    .select()
    .from(workflowSteps)
    .where(
      and(
        eq(workflowSteps.tenantId, input.tenantId),
        eq(workflowSteps.versionId, versionId),
        eq(workflowSteps.isInitial, true),
      ),
    )
    .limit(1);
  if (!initialStep) {
    throw new Error(`Versão ${versionId} sem etapa inicial`);
  }

  const now = new Date();
  const currentDepartmentId = initialStep.useCategoryDepartment
    ? categoryDepartmentId
    : initialStep.departmentId;
  const stepDueAt = stepDueAtFrom(now, initialStep.slaDays, initialStep.stepType);
  const closedAt = initialStep.stepType === 'final' ? now : null;

  const [instance] = await tx
    .insert(occurrenceWorkflows)
    .values({
      tenantId: input.tenantId,
      occurrenceId: input.occurrenceId,
      versionId,
      currentStepId: initialStep.id,
      currentDepartmentId,
      stepDueAt,
      enteredAt: now,
      closedAt,
      updatedAt: now,
    })
    .returning();

  await tx.insert(occurrenceStepEvents).values({
    tenantId: input.tenantId,
    instanceId: instance!.id,
    occurrenceId: input.occurrenceId,
    fromStepId: input.fromStepId ?? null,
    toStepId: initialStep.id,
    fromDepartmentId: input.fromDepartmentId ?? null,
    toDepartmentId: currentDepartmentId,
    eventKind: input.eventKind ?? 'enter',
    actorUserId: input.actorUserId ?? null,
    comment: input.comment ?? null,
    visibleToCitizen: initialStep.visibleToCitizen,
    details: input.details ?? null,
  });

  return {
    instanceId: instance!.id,
    workflowId,
    versionId,
    step: initialStep,
    currentDepartmentId,
    stepDueAt,
  };
}

/**
 * Garante que uma ocorrência existente (inclusive criada em fixtures de teste) tenha uma
 * instância de workflow materializada, mapeando o status atual caso ainda não exista nenhuma.
 */
export async function ensureOccurrenceWorkflow(
  tx: Transaction,
  tenantId: string,
  occurrenceId: string,
  options: { lock?: boolean } = {},
) {
  const existingQuery = tx
    .select()
    .from(occurrenceWorkflows)
    .where(
      and(
        eq(occurrenceWorkflows.tenantId, tenantId),
        eq(occurrenceWorkflows.occurrenceId, occurrenceId),
      ),
    )
    .orderBy(
      sql`${occurrenceWorkflows.closedAt} IS NOT NULL ASC`,
      desc(occurrenceWorkflows.updatedAt),
    )
    .limit(1);

  const [existing] = options.lock
    ? await existingQuery.for('update', { of: occurrenceWorkflows })
    : await existingQuery;
  if (existing) return existing;

  const [occ] = await tx
    .select({
      id: occurrences.id,
      status: occurrences.status,
      categoryId: occurrences.categoryId,
      createdAt: occurrences.createdAt,
      updatedAt: occurrences.updatedAt,
    })
    .from(occurrences)
    .where(and(eq(occurrences.tenantId, tenantId), eq(occurrences.id, occurrenceId)))
    .limit(1);
  if (!occ || occ.status === 'merged') return undefined;

  const [activeWo] = await tx
    .select({ status: workOrders.status })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.tenantId, tenantId),
        eq(workOrders.occurrenceId, occurrenceId),
        inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]),
      ),
    )
    .orderBy(desc(workOrders.createdAt))
    .limit(1);

  const { versionId, categoryDepartmentId } = await resolvePublishedVersionForCategory(
    tx,
    tenantId,
    occ.categoryId,
  );
  const steps = await tx
    .select()
    .from(workflowSteps)
    .where(and(eq(workflowSteps.tenantId, tenantId), eq(workflowSteps.versionId, versionId)));

  const targetKey =
    occ.status === 'triage'
      ? 'triagem'
      : occ.status === 'in_progress'
        ? activeWo?.status === 'awaiting_review'
          ? 'revisao'
          : activeWo?.status === 'impeded'
            ? 'impedimento'
            : 'execucao'
        : occ.status === 'awaiting_confirmation'
          ? 'confirmacao'
          : occ.status === 'completed'
            ? 'concluida'
            : occ.status === 'rejected'
              ? 'recusada'
              : occ.status === 'cancelled'
                ? 'cancelada'
                : 'triagem';

  // A pendência da concessionária é reconhecida pelo status público, não pela chave (#14). Num
  // fluxo personalizado sem etapa de status `pending_utility`, a ocorrência cai na etapa
  // inicial, como qualquer status sem etapa equivalente; o gestor a move dali.
  const pendingUtilityStep =
    occ.status === 'pending_utility'
      ? steps.find((s) => s.publicStatus === 'pending_utility')
      : undefined;
  const step =
    pendingUtilityStep ??
    steps.find((s) => s.key === targetKey) ??
    steps.find((s) => s.isInitial) ??
    steps[0]!;

  const currentDepartmentId = step.useCategoryDepartment ? categoryDepartmentId : step.departmentId;
  const closedAt = step.stepType === 'final' ? occ.updatedAt : null;
  const stepDueAt = stepDueAtFrom(occ.updatedAt, step.slaDays, step.stepType);

  const [created] = await tx
    .insert(occurrenceWorkflows)
    .values({
      tenantId,
      occurrenceId,
      versionId,
      currentStepId: step.id,
      currentDepartmentId,
      stepDueAt,
      enteredAt: occ.updatedAt,
      closedAt,
      updatedAt: occ.updatedAt,
    })
    .returning();

  await tx.insert(occurrenceStepEvents).values({
    tenantId,
    instanceId: created!.id,
    occurrenceId,
    toStepId: step.id,
    toDepartmentId: currentDepartmentId,
    eventKind: 'enter',
    visibleToCitizen: step.visibleToCitizen,
    createdAt: occ.createdAt,
  });

  return created!;
}

/**
 * Sincroniza o status público das solicitações não finais e o status da ocorrência quando
 * o status público da nova etapa muda.
 */
async function syncPublicStatus(
  tx: Transaction,
  input: {
    tenantId: string;
    occurrenceId: string;
    currentOccurrenceStatus: OccurrenceStatus;
    toPublicStatus: RequestStatus;
    actorUserId: string | null;
    comment?: string | null;
    rejectionReason?: string | null;
  },
) {
  const now = new Date();
  const nextOccurrenceStatus = PUBLIC_STATUS_TO_OCCURRENCE_STATUS[input.toPublicStatus];
  if (nextOccurrenceStatus !== input.currentOccurrenceStatus) {
    await tx
      .update(occurrences)
      .set({
        status: nextOccurrenceStatus,
        ...(nextOccurrenceStatus === 'rejected' && input.rejectionReason !== undefined
          ? { rejectionReason: input.rejectionReason }
          : {}),
        updatedAt: now,
      })
      .where(and(eq(occurrences.tenantId, input.tenantId), eq(occurrences.id, input.occurrenceId)));
    await tx.insert(statusEvents).values({
      tenantId: input.tenantId,
      occurrenceId: input.occurrenceId,
      fromStatus: input.currentOccurrenceStatus,
      toStatus: nextOccurrenceStatus,
      actorUserId: input.actorUserId,
      comment: input.comment ?? null,
    });
  }

  const reqs = await tx
    .select({ id: requests.id, status: requests.status })
    .from(requests)
    .where(
      and(eq(requests.tenantId, input.tenantId), eq(requests.occurrenceId, input.occurrenceId)),
    )
    .orderBy(asc(requests.createdAt), asc(requests.id))
    .for('update');

  for (const row of reqs) {
    if (FINAL_REQUEST_STATUSES.includes(row.status)) continue;
    if (row.status === input.toPublicStatus) continue;
    await tx
      .update(requests)
      .set({ status: input.toPublicStatus, statusChangedAt: now, updatedAt: now })
      .where(eq(requests.id, row.id));
    await tx.insert(statusEvents).values({
      tenantId: input.tenantId,
      occurrenceId: input.occurrenceId,
      requestId: row.id,
      fromStatus: row.status,
      toStatus: input.toPublicStatus,
      actorUserId: input.actorUserId,
      comment: input.comment ?? null,
    });
  }
}

/** Cancela a atividade ativa da ocorrência, se existir. */
async function cancelActiveWorkOrder(
  tx: Transaction,
  tenantId: string,
  occurrenceId: string,
  actorUserId: string | null,
  comment?: string | null,
) {
  const [order] = await tx
    .select({ id: workOrders.id, status: workOrders.status })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.tenantId, tenantId),
        eq(workOrders.occurrenceId, occurrenceId),
        inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]),
      ),
    )
    .for('update')
    .limit(1);
  if (!order) return;
  const check = applyWorkOrderAction(order.status, 'cancel', 'tenant_admin');
  if (!check.ok) return;
  await tx
    .update(workOrders)
    .set({ status: 'cancelled', updatedAt: new Date() })
    .where(eq(workOrders.id, order.id));
  await tx.insert(statusEvents).values({
    tenantId,
    occurrenceId,
    workOrderId: order.id,
    fromStatus: order.status,
    toStatus: 'cancelled',
    actorUserId,
    comment: comment ?? null,
  });
}

/** Marcador do roteiro (#13) nos `details` do evento: `route` na entrada, `routeRemoved` na saída. */
function routeMarker(details: Record<string, unknown> | null): OccurrenceStepEventRow['route'] {
  const marker = details?.route ?? details?.routeRemoved;
  if (!marker || typeof marker !== 'object') return null;
  const { id, name, position } = marker as Record<string, unknown>;
  if (typeof id !== 'string' || typeof name !== 'string') return null;
  return { id, name, position: typeof position === 'number' ? position : null };
}

function canPanelIdentityRunTransition(
  identity: PanelIdentity,
  allowedActors: readonly string[],
  currentDepartmentId: string | null,
): boolean {
  if (identity.role === 'tenant_admin') {
    return allowedActors.includes('tenant_admin') || allowedActors.includes('manager');
  }
  if (!allowedActors.includes('manager')) return false;
  if (currentDepartmentId === null) return false;
  return identity.departmentIds !== null && identity.departmentIds.includes(currentDepartmentId);
}

/**
 * Carrega o estado atual do workflow de uma ocorrência, as transições disponíveis para
 * quem pede e a linha do tempo de etapas percorridas.
 */
export async function loadOccurrenceWorkflow(
  db: Database,
  identity: PanelIdentity,
  occurrenceId: string,
  storage?: Pick<Storage, 'presignGet'>,
): Promise<OccurrenceWorkflow | undefined> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [occ] = await tx
      .select({
        id: occurrences.id,
        status: occurrences.status,
        categoryDepartmentId: categories.departmentId,
      })
      .from(occurrences)
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(
        and(
          eq(occurrences.tenantId, identity.tenantId),
          eq(occurrences.id, occurrenceId),
          ne(occurrences.status, 'merged'),
        ),
      )
      .limit(1);
    if (!occ) return undefined;

    const instance = await ensureOccurrenceWorkflow(tx, identity.tenantId, occurrenceId);
    if (!instance) return undefined;

    // Verifica escopo do gestor: pode ver se está no seu posto atual, se é da categoria do seu
    // posto ou se a ocorrência já passou por algum dos seus postos.
    if (identity.departmentIds !== null) {
      const inCurrent =
        instance.currentDepartmentId !== null &&
        identity.departmentIds.includes(instance.currentDepartmentId);
      const inCategory = identity.departmentIds.includes(occ.categoryDepartmentId);
      if (!inCurrent && !inCategory) {
        const passed =
          identity.departmentIds.length === 0
            ? []
            : await tx
                .select({ id: occurrenceStepEvents.id })
                .from(occurrenceStepEvents)
                .where(
                  and(
                    eq(occurrenceStepEvents.tenantId, identity.tenantId),
                    eq(occurrenceStepEvents.occurrenceId, occurrenceId),
                    inArray(occurrenceStepEvents.toDepartmentId, identity.departmentIds),
                  ),
                )
                .limit(1);
        if (passed.length === 0) return undefined;
      }
    }

    const [versionMeta] = await tx
      .select({
        workflowId: workflows.id,
        workflowName: workflows.name,
        versionId: workflowVersions.id,
        versionNumber: workflowVersions.versionNumber,
      })
      .from(workflowVersions)
      .innerJoin(workflows, eq(workflows.id, workflowVersions.workflowId))
      .where(eq(workflowVersions.id, instance.versionId))
      .limit(1);

    const [stepRow] = await tx
      .select({
        id: workflowSteps.id,
        key: workflowSteps.key,
        name: workflowSteps.name,
        stepType: workflowSteps.stepType,
        publicStatus: workflowSteps.publicStatus,
        slaDays: workflowSteps.slaDays,
        visibleToCitizen: workflowSteps.visibleToCitizen,
      })
      .from(workflowSteps)
      .where(eq(workflowSteps.id, instance.currentStepId))
      .limit(1);

    let currentDepartmentName: string | null = null;
    if (instance.currentDepartmentId) {
      const [dept] = await tx
        .select({ name: departments.name })
        .from(departments)
        .where(eq(departments.id, instance.currentDepartmentId))
        .limit(1);
      currentDepartmentName = dept?.name ?? null;
    }

    const outgoingRows =
      instance.closedAt !== null || stepRow!.stepType === 'final' || stepRow!.stepType === 'citizen'
        ? []
        : await tx
            .select({
              id: workflowTransitions.id,
              key: workflowTransitions.key,
              label: workflowTransitions.label,
              allowedActors: workflowTransitions.allowedActors,
              requirements: workflowTransitions.requirements,
              visibleToCitizen: workflowTransitions.visibleToCitizen,
              toStepId: workflowSteps.id,
              toStepKey: workflowSteps.key,
              toStepName: workflowSteps.name,
              toStepType: workflowSteps.stepType,
              toPublicStatus: workflowSteps.publicStatus,
              toStepSlaDays: workflowSteps.slaDays,
              toDepartmentId: workflowSteps.departmentId,
              toUseCategoryDept: workflowSteps.useCategoryDepartment,
            })
            .from(workflowTransitions)
            .innerJoin(workflowSteps, eq(workflowSteps.id, workflowTransitions.toStepId))
            .where(
              and(
                eq(workflowTransitions.tenantId, identity.tenantId),
                eq(workflowTransitions.versionId, instance.versionId),
                eq(workflowTransitions.fromStepId, instance.currentStepId),
                eq(workflowTransitions.trigger, 'manual'),
              ),
            )
            .orderBy(asc(workflowTransitions.sortOrder), asc(workflowTransitions.key));

    const deptIds = new Set<string>();
    for (const row of outgoingRows) {
      const targetDept = row.toUseCategoryDept ? occ.categoryDepartmentId : row.toDepartmentId;
      if (targetDept) deptIds.add(targetDept);
    }
    const deptNameMap = new Map<string, string>();
    if (deptIds.size > 0) {
      const deptRows = await tx
        .select({ id: departments.id, name: departments.name })
        .from(departments)
        .where(
          and(eq(departments.tenantId, identity.tenantId), inArray(departments.id, [...deptIds])),
        );
      for (const d of deptRows) deptNameMap.set(d.id, d.name);
    }

    const availableTransitions: AvailableWorkflowTransition[] = outgoingRows
      .filter((row) =>
        canPanelIdentityRunTransition(identity, row.allowedActors, instance.currentDepartmentId),
      )
      .map((row) => {
        const toDepartmentId = row.toUseCategoryDept
          ? occ.categoryDepartmentId
          : row.toDepartmentId;
        return {
          id: row.id,
          key: row.key,
          label: row.label,
          toStepId: row.toStepId,
          toStepKey: row.toStepKey,
          toStepName: row.toStepName,
          toStepType: row.toStepType,
          toPublicStatus: row.toPublicStatus,
          toStepSlaDays: row.toStepSlaDays,
          toDepartmentId,
          toDepartmentName: toDepartmentId ? (deptNameMap.get(toDepartmentId) ?? null) : null,
          requirements: row.requirements,
          visibleToCitizen: row.visibleToCitizen,
        };
      });

    const [activeWo] = await tx
      .select({ id: workOrders.id, dueAt: workOrders.dueAt })
      .from(workOrders)
      .where(
        and(
          eq(workOrders.tenantId, identity.tenantId),
          eq(workOrders.occurrenceId, occurrenceId),
          inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]),
        ),
      )
      .orderBy(desc(workOrders.createdAt))
      .limit(1);

    const canActOnStation =
      identity.role === 'tenant_admin' ||
      (instance.currentDepartmentId !== null &&
        identity.departmentIds !== null &&
        identity.departmentIds.includes(instance.currentDepartmentId));
    const needsFieldAssignment =
      instance.closedAt === null && stepRow!.stepType === 'field' && !activeWo && canActOnStation;

    const eventsResult = await tx.execute<{
      id: string;
      event_kind: OccurrenceStepEventRow['eventKind'];
      from_step_id: string | null;
      from_step_name: string | null;
      to_step_id: string | null;
      to_step_name: string | null;
      from_department_name: string | null;
      to_department_name: string | null;
      transition_key: string | null;
      transition_label: string | null;
      trigger: OccurrenceStepEventRow['trigger'];
      actor_name: string | null;
      comment: string | null;
      visible_to_citizen: boolean;
      opening: OccurrenceStepEventRow['opening'];
      details: Record<string, unknown> | null;
      photo_keys: string[] | null;
      created_at_ms: number;
    }>(sql`
      SELECT
        e.id,
        e.event_kind,
        e.from_step_id,
        fs.name AS from_step_name,
        e.to_step_id,
        ts.name AS to_step_name,
        fd.name AS from_department_name,
        td.name AS to_department_name,
        e.transition_key,
        wt.label AS transition_label,
        wt.trigger,
        -- Cidadão que pediu anonimato não aparece pelo nome (RF-32). Vale para qualquer
        -- solicitação anônima dele na prefeitura: a junção de ocorrências leva os relatos para
        -- outra, mas os eventos ficam na de origem.
        CASE
          WHEN EXISTS (
            SELECT 1 FROM requests ar
            WHERE ar.tenant_id = e.tenant_id AND ar.citizen_id = e.actor_user_id AND ar.anonymous
          ) THEN ${ANONYMOUS_CITIZEN_LABEL}
          ELSE u.name
        END AS actor_name,
        e.comment,
        e.visible_to_citizen,
        e.details,
        CASE
          WHEN e.event_kind <> 'enter' THEN NULL
          WHEN coalesce(e.details ? 'splitFrom', false) THEN 'split'
          WHEN e.actor_user_id IS NULL THEN 'backfill'
          ELSE 'citizen'
        END AS opening,
        (
          SELECT array_agg(p.storage_key ORDER BY p.created_at, p.id)
          FROM photos p
          WHERE p.step_event_id = e.id AND p.purpose = 'transition'
        ) AS photo_keys,
        (extract(epoch FROM e.created_at) * 1000)::float8 AS created_at_ms
      FROM occurrence_step_events e
      LEFT JOIN workflow_steps fs ON fs.id = e.from_step_id
      LEFT JOIN workflow_steps ts ON ts.id = e.to_step_id
      LEFT JOIN departments fd ON fd.id = e.from_department_id
      LEFT JOIN departments td ON td.id = e.to_department_id
      LEFT JOIN workflow_transitions wt ON wt.id = e.transition_id
      LEFT JOIN users u ON u.id = e.actor_user_id
      WHERE e.tenant_id = ${identity.tenantId}
        AND e.occurrence_id = ${occurrenceId}
      ORDER BY e.created_at ASC, e.id ASC
    `);

    // Links temporários das fotos de transição (#11); sem storage, a lista fica vazia.
    const sign = async (keys: string[] | null) =>
      storage && keys
        ? Promise.all(keys.map((key) => storage.presignGet(key, TRANSITION_PHOTO_URL_SECONDS)))
        : [];
    const photoUrls = await Promise.all(eventsResult.rows.map((r) => sign(r.photo_keys)));
    const history: OccurrenceStepEventRow[] = eventsResult.rows.map((r, index) => ({
      id: r.id,
      eventKind: r.event_kind,
      fromStepId: r.from_step_id,
      fromStepName: r.from_step_name,
      toStepId: r.to_step_id,
      toStepName: r.to_step_name,
      fromDepartmentName: r.from_department_name,
      toDepartmentName: r.to_department_name,
      transitionKey: r.transition_key,
      transitionLabel: r.transition_label,
      trigger: r.trigger,
      actorName: r.actor_name,
      comment: r.comment,
      visibleToCitizen: r.visible_to_citizen,
      opening: r.opening,
      route: routeMarker(r.details),
      photoUrls: photoUrls[index]!,
      createdAt: new Date(r.created_at_ms).toISOString(),
    }));

    return {
      instanceId: instance.id,
      workflowId: versionMeta!.workflowId,
      workflowName: versionMeta!.workflowName,
      versionId: versionMeta!.versionId,
      versionNumber: versionMeta!.versionNumber,
      currentStep: {
        id: stepRow!.id,
        key: stepRow!.key,
        name: stepRow!.name,
        stepType: stepRow!.stepType,
        publicStatus: stepRow!.publicStatus,
        departmentId: instance.currentDepartmentId,
        departmentName: currentDepartmentName,
        slaDays: stepRow!.slaDays,
        visibleToCitizen: stepRow!.visibleToCitizen,
      },
      // Prazo atual (relógio único do painel): na etapa de campo com atividade datada, a data
      // combinada com a equipe; senão, o prazo da etapa.
      stepDueAt:
        (stepRow!.stepType === 'field' && activeWo?.dueAt
          ? activeWo.dueAt
          : instance.stepDueAt
        )?.toISOString() ?? null,
      enteredAt: instance.enteredAt.toISOString(),
      closedAt: instance.closedAt?.toISOString() ?? null,
      needsFieldAssignment,
      availableTransitions,
      history,
    };
  });
}

/**
 * Executa uma transição manual do painel dentro de uma transação com `SELECT ... FOR UPDATE`.
 */
export async function executeWorkflowTransitionInTx(
  tx: Transaction,
  identity: PanelIdentity,
  occurrenceId: string,
  body: WorkflowTransitionBody,
): Promise<WorkflowEngineResult<WorkflowTransitionResponse>> {
  const [occ] = await tx
    .select({
      id: occurrences.id,
      status: occurrences.status,
      categoryId: occurrences.categoryId,
      categoryDepartmentId: categories.departmentId,
    })
    .from(occurrences)
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .where(and(eq(occurrences.tenantId, identity.tenantId), eq(occurrences.id, occurrenceId)))
    .for('update', { of: occurrences })
    .limit(1);

  if (!occ) return fail({ status: 404, code: 'occurrence_not_found' });
  if (occ.status === 'merged') return fail({ status: 409, code: 'occurrence_unavailable' });

  const instance = await ensureOccurrenceWorkflow(tx, identity.tenantId, occurrenceId, {
    lock: true,
  });
  if (!instance || instance.closedAt !== null) {
    return fail({ status: 409, code: 'occurrence_unavailable' });
  }

  // Gestor sem acesso ao posto atual recebe 403/404 conforme visibilidade.
  if (
    identity.role === 'manager' &&
    (instance.currentDepartmentId === null ||
      !identity.departmentIds?.includes(instance.currentDepartmentId))
  ) {
    return fail({ status: 403, code: 'forbidden_transition' });
  }

  const [fromStep] = await tx
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.id, instance.currentStepId))
    .limit(1);

  const [transition] = await tx
    .select()
    .from(workflowTransitions)
    .where(
      and(
        eq(workflowTransitions.tenantId, identity.tenantId),
        eq(workflowTransitions.versionId, instance.versionId),
        eq(workflowTransitions.fromStepId, instance.currentStepId),
        eq(workflowTransitions.key, body.transition),
        eq(workflowTransitions.trigger, 'manual'),
      ),
    )
    .limit(1);
  if (!transition) return fail({ status: 409, code: 'transition_not_available' });

  if (
    !canPanelIdentityRunTransition(identity, transition.allowedActors, instance.currentDepartmentId)
  ) {
    return fail({ status: 403, code: 'forbidden_transition' });
  }

  const [toStep] = await tx
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.id, transition.toStepId))
    .limit(1);

  const toDepartmentId = toStep!.useCategoryDepartment
    ? occ.categoryDepartmentId
    : toStep!.departmentId;

  const req: TransitionRequirements = transition.requirements;
  if (req.reason) {
    const reason = body.reason?.trim() ?? '';
    if (reason.length < TRANSITION_REASON_MIN)
      return fail({ status: 422, code: 'reason_required' });
  }
  if (req.comment) {
    const comment = body.comment?.trim() ?? '';
    if (comment.length === 0) return fail({ status: 422, code: 'comment_required' });
  }
  const photoKeys = [...new Set(body.photoKeys ?? [])];
  if (req.photo && photoKeys.length === 0) {
    return fail({ status: 422, code: 'photo_required' });
  }
  if (photoKeys.length > 0) {
    // A chave precisa ser desta prefeitura e ainda não usada (a existência no armazenamento é
    // conferida antes da transação, em executeWorkflowTransition).
    if (photoKeys.some((key) => !isTransitionPhotoKey(identity.tenantId, key))) {
      return fail({ status: 422, code: 'photo_not_found' });
    }
    const [used] = await tx
      .select({ id: photos.id })
      .from(photos)
      .where(inArray(photos.storageKey, photoKeys))
      .limit(1);
    if (used) return fail({ status: 422, code: 'photo_not_found' });
  }
  if (req.dueDate && !body.dueDate) {
    return fail({ status: 422, code: 'due_date_required' });
  }
  if (body.dueDate && body.dueDate < todayInSaoPaulo()) {
    return fail({ status: 422, code: 'due_date_in_past' });
  }
  if (req.team && !body.teamId) {
    return fail({ status: 422, code: 'team_not_eligible' });
  }

  const eligibleDeptForTeam = toDepartmentId ?? instance.currentDepartmentId;
  if (body.teamId) {
    if (!eligibleDeptForTeam) return fail({ status: 422, code: 'team_not_eligible' });
    const team = await findStationTeam(tx, identity.tenantId, body.teamId, eligibleDeptForTeam);
    if (!team) return fail({ status: 422, code: 'team_not_eligible' });
  }

  const [activeWo] = await tx
    .select({
      id: workOrders.id,
      status: workOrders.status,
      teamId: workOrders.teamId,
    })
    .from(workOrders)
    .where(
      and(
        eq(workOrders.tenantId, identity.tenantId),
        eq(workOrders.occurrenceId, occurrenceId),
        inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]),
      ),
    )
    .for('update')
    .limit(1);

  // Levar à execução pela primeira vez (etapa de campo ou concessionária, sem atividade e fora
  // da concessionária) pede decidir o relato parecido (#50). Quem já está em execução segue
  // livre: pedir ajuste, reagendar, impedimento → concessionária, retomar.
  if (
    !activeWo &&
    occ.status !== 'pending_utility' &&
    (toStep!.stepType === 'field' || toStep!.publicStatus === 'pending_utility') &&
    (await hasPendingMergeSuggestion(tx, occurrenceId))
  ) {
    return fail({ status: 409, code: MERGE_SUGGESTION_PENDING });
  }

  const now = new Date();
  let resultingWorkOrderId: string | null = activeWo?.id ?? null;

  // Gestão da atividade de campo associada à transição:
  if (
    activeWo &&
    activeWo.status === 'awaiting_review' &&
    toStep!.stepType === 'field' &&
    !body.teamId
  ) {
    // Pedido de ajuste (rework): mantém a mesma atividade em rework_requested.
    await tx
      .update(workOrders)
      .set({ status: 'rework_requested', updatedAt: now })
      .where(eq(workOrders.id, activeWo.id));
    await tx.insert(statusEvents).values({
      tenantId: identity.tenantId,
      occurrenceId,
      workOrderId: activeWo.id,
      fromStatus: activeWo.status,
      toStatus: 'rework_requested',
      actorUserId: identity.userId,
      comment: body.comment ?? null,
    });
  } else if (
    activeWo &&
    activeWo.status === 'awaiting_review' &&
    (toStep!.stepType === 'citizen' ||
      (toStep!.stepType === 'final' && toStep!.publicStatus === 'completed'))
  ) {
    // Publicação da revisão: marca fotos selecionadas e conclui a atividade.
    const pubIds = [...new Set(body.publishedPhotoIds ?? [])];
    if (pubIds.length > 0) {
      const foundPhotos = await tx
        .select({ id: photos.id })
        .from(photos)
        .where(
          and(
            inArray(photos.id, pubIds),
            eq(photos.workOrderId, activeWo.id),
            eq(photos.purpose, 'completion'),
            eq(photos.review, 'pending'),
            // Foto de registro de campo (#22) não se publica pela revisão.
            isNull(photos.fieldReportId),
          ),
        );
      if (foundPhotos.length !== pubIds.length) {
        return fail({ status: 422, code: 'photo_not_found' });
      }
      await tx.update(photos).set({ review: 'published' }).where(inArray(photos.id, pubIds));
    }
    await tx
      .update(photos)
      .set({ review: 'discarded' })
      .where(
        and(
          eq(photos.workOrderId, activeWo.id),
          eq(photos.purpose, 'completion'),
          eq(photos.review, 'pending'),
          isNull(photos.fieldReportId),
        ),
      );
    await tx
      .update(workOrders)
      .set({
        status: 'completed',
        publicNote: body.publicNote ?? body.comment ?? null,
        publishedAt: now,
        updatedAt: now,
      })
      .where(eq(workOrders.id, activeWo.id));
    await tx.insert(statusEvents).values({
      tenantId: identity.tenantId,
      occurrenceId,
      workOrderId: activeWo.id,
      fromStatus: activeWo.status,
      toStatus: 'completed',
      actorUserId: identity.userId,
      comment: body.publicNote ?? body.comment ?? null,
    });
    resultingWorkOrderId = activeWo.id;
  } else if (
    activeWo &&
    activeWo.status === 'impeded' &&
    toStep!.stepType === 'field' &&
    (!body.teamId || body.teamId === activeWo.teamId)
  ) {
    // Reagendamento da mesma atividade impedida.
    await tx
      .update(workOrders)
      .set({
        status: 'assigned',
        dueAt: body.dueDate ? dueAtFor(body.dueDate) : null,
        updatedAt: now,
      })
      .where(eq(workOrders.id, activeWo.id));
    await tx.insert(statusEvents).values({
      tenantId: identity.tenantId,
      occurrenceId,
      workOrderId: activeWo.id,
      fromStatus: activeWo.status,
      toStatus: 'assigned',
      actorUserId: identity.userId,
      comment: body.comment ?? null,
    });
  } else {
    // Qualquer outra saída cancela a atividade ativa anterior (regra 4 da spec).
    if (activeWo) {
      await cancelActiveWorkOrder(
        tx,
        identity.tenantId,
        occurrenceId,
        identity.userId,
        body.reason ?? body.comment ?? null,
      );
      resultingWorkOrderId = null;
    }
    // Se entrando em etapa de campo já com equipe informada, cria a atividade.
    if (toStep!.stepType === 'field' && body.teamId) {
      const [created] = await tx
        .insert(workOrders)
        .values({
          tenantId: identity.tenantId,
          occurrenceId,
          teamId: body.teamId,
          status: 'assigned',
          dueAt: body.dueDate ? dueAtFor(body.dueDate) : null,
          managerInstructions: body.instructions ?? body.comment ?? null,
        })
        .returning({ id: workOrders.id });
      await tx.insert(statusEvents).values({
        tenantId: identity.tenantId,
        occurrenceId,
        workOrderId: created!.id,
        toStatus: 'assigned',
        actorUserId: identity.userId,
      });
      resultingWorkOrderId = created!.id;
    }
  }

  const stepDueAt = stepDueAtFrom(now, toStep!.slaDays, toStep!.stepType);
  const closedAt = toStep!.stepType === 'final' ? now : null;

  await tx
    .update(occurrenceWorkflows)
    .set({
      currentStepId: toStep!.id,
      currentDepartmentId: toDepartmentId,
      stepDueAt,
      enteredAt: now,
      closedAt,
      updatedAt: now,
    })
    .where(eq(occurrenceWorkflows.id, instance.id));

  const eventComment = body.reason ?? body.comment ?? null;
  const [event] = await tx
    .insert(occurrenceStepEvents)
    .values({
      tenantId: identity.tenantId,
      instanceId: instance.id,
      occurrenceId,
      fromStepId: fromStep!.id,
      toStepId: toStep!.id,
      fromDepartmentId: instance.currentDepartmentId,
      toDepartmentId,
      transitionId: transition.id,
      transitionKey: transition.key,
      eventKind: 'transition',
      actorUserId: identity.userId,
      comment: eventComment,
      visibleToCitizen: transition.visibleToCitizen || toStep!.visibleToCitizen,
    })
    .returning({ id: occurrenceStepEvents.id });

  // Fotos da transição (#11), ligadas ao evento de etapa, na mesma transação.
  if (photoKeys.length > 0) {
    const inserted = await tx
      .insert(photos)
      .values(
        photoKeys.map((storageKey) => ({
          tenantId: identity.tenantId,
          stepEventId: event!.id,
          storageKey,
          uploadedBy: identity.userId,
          purpose: 'transition' as const,
        })),
      )
      .onConflictDoNothing({ target: photos.storageKey })
      .returning({ id: photos.id });
    // Outra transição gravou a mesma chave no meio: o erro desfaz tudo (vira 422 fora daqui).
    if (inserted.length !== photoKeys.length) throw new TransitionPhotoTakenError();
  }

  if (
    toStep!.publicStatus !== fromStep!.publicStatus ||
    PUBLIC_STATUS_TO_OCCURRENCE_STATUS[toStep!.publicStatus] !== occ.status
  ) {
    await syncPublicStatus(tx, {
      tenantId: identity.tenantId,
      occurrenceId,
      currentOccurrenceStatus: occ.status,
      toPublicStatus: toStep!.publicStatus,
      actorUserId: identity.userId,
      comment: transition.visibleToCitizen ? eventComment : null,
      rejectionReason: toStep!.publicStatus === 'rejected' ? eventComment : undefined,
    });
  }

  return {
    ok: {
      occurrenceId,
      instanceId: instance.id,
      currentStepId: toStep!.id,
      currentStepKey: toStep!.key,
      currentStepName: toStep!.name,
      currentDepartmentId: toDepartmentId,
      stepDueAt: stepDueAt?.toISOString() ?? null,
      workOrderId: resultingWorkOrderId,
    },
  };
}

export async function executeWorkflowTransition(
  db: Database,
  identity: PanelIdentity,
  occurrenceId: string,
  body: WorkflowTransitionBody,
  storage?: Pick<Storage, 'head'>,
): Promise<WorkflowEngineResult<WorkflowTransitionResponse>> {
  // Fotos da transição (#11): a chave é desta prefeitura e o arquivo existe no armazenamento.
  // O HEAD fica fora da transação, para não segurar as travas durante a rede.
  const photoKeys = [...new Set(body.photoKeys ?? [])];
  if (photoKeys.length > 0) {
    if (photoKeys.some((key) => !isTransitionPhotoKey(identity.tenantId, key))) {
      return fail({ status: 422, code: 'photo_not_found' });
    }
    if (!storage) return fail({ status: 503, code: 'storage_not_configured' });
    let heads: ({ bytes: number } | null)[];
    try {
      const signal = AbortSignal.timeout(TRANSITION_PHOTO_HEAD_TIMEOUT_MS);
      heads = await Promise.all(photoKeys.map((key) => storage.head(key, signal)));
    } catch {
      return fail({ status: 503, code: 'storage_unavailable' });
    }
    if (heads.some((head) => !head || head.bytes === 0)) {
      return fail({ status: 422, code: 'photo_not_found' });
    }
  }
  try {
    return await withContext(db, panelDbContext(identity), (tx) =>
      executeWorkflowTransitionInTx(tx, identity, occurrenceId, body),
    );
  } catch (error) {
    if (error instanceof TransitionPhotoTakenError) {
      return fail({ status: 422, code: 'photo_not_found' });
    }
    throw error;
  }
}

/**
 * Dispara uma transição automática de resultado da atividade de campo (`field_complete` ou
 * `field_impediment`) dentro da transação do agente.
 */
export async function triggerFieldWorkflowHook(
  tx: Transaction,
  input: {
    tenantId: string;
    occurrenceId: string;
    trigger: Extract<WorkflowTransitionTrigger, 'field_complete' | 'field_impediment'>;
    actorUserId: string;
    comment?: string | null;
  },
): Promise<void> {
  const [occ] = await tx
    .select({
      id: occurrences.id,
      status: occurrences.status,
      categoryDepartmentId: categories.departmentId,
    })
    .from(occurrences)
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .where(and(eq(occurrences.tenantId, input.tenantId), eq(occurrences.id, input.occurrenceId)))
    .limit(1);
  if (!occ || occ.status === 'merged') return;

  const instance = await ensureOccurrenceWorkflow(tx, input.tenantId, input.occurrenceId, {
    lock: true,
  });
  if (!instance || instance.closedAt !== null) return;

  const [fromStep] = await tx
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.id, instance.currentStepId))
    .limit(1);

  const [transition] = await tx
    .select()
    .from(workflowTransitions)
    .where(
      and(
        eq(workflowTransitions.tenantId, input.tenantId),
        eq(workflowTransitions.versionId, instance.versionId),
        eq(workflowTransitions.fromStepId, instance.currentStepId),
        eq(workflowTransitions.trigger, input.trigger),
      ),
    )
    .limit(1);
  if (!transition) return;

  const [toStep] = await tx
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.id, transition.toStepId))
    .limit(1);

  const now = new Date();
  const toDepartmentId = toStep!.useCategoryDepartment
    ? occ.categoryDepartmentId
    : toStep!.departmentId;
  const stepDueAt = stepDueAtFrom(now, toStep!.slaDays, toStep!.stepType);
  const closedAt = toStep!.stepType === 'final' ? now : null;

  await tx
    .update(occurrenceWorkflows)
    .set({
      currentStepId: toStep!.id,
      currentDepartmentId: toDepartmentId,
      stepDueAt,
      enteredAt: now,
      closedAt,
      updatedAt: now,
    })
    .where(eq(occurrenceWorkflows.id, instance.id));

  await tx.insert(occurrenceStepEvents).values({
    tenantId: input.tenantId,
    instanceId: instance.id,
    occurrenceId: input.occurrenceId,
    fromStepId: fromStep!.id,
    toStepId: toStep!.id,
    fromDepartmentId: instance.currentDepartmentId,
    toDepartmentId,
    transitionId: transition.id,
    transitionKey: transition.key,
    eventKind: 'transition',
    actorUserId: input.actorUserId,
    comment: input.comment ?? null,
    visibleToCitizen: transition.visibleToCitizen || toStep!.visibleToCitizen,
  });

  if (toStep!.publicStatus !== fromStep!.publicStatus) {
    await syncPublicStatus(tx, {
      tenantId: input.tenantId,
      occurrenceId: input.occurrenceId,
      currentOccurrenceStatus: occ.status,
      toPublicStatus: toStep!.publicStatus,
      actorUserId: input.actorUserId,
      comment: transition.visibleToCitizen ? (input.comment ?? null) : null,
    });
  }
}

/**
 * Sincroniza a instância do workflow quando a ação do cidadão (confirmar a última solicitação,
 * contestar ou cancelar a última solicitação) altera o estado da ocorrência.
 */
export async function triggerCitizenWorkflowHook(
  tx: Transaction,
  input: {
    tenantId: string;
    occurrenceId: string;
    action: 'confirm' | 'contest' | 'cancel';
    actorUserId: string;
    comment?: string | null;
  },
): Promise<void> {
  const [occ] = await tx
    .select({
      id: occurrences.id,
      categoryDepartmentId: categories.departmentId,
    })
    .from(occurrences)
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .where(and(eq(occurrences.tenantId, input.tenantId), eq(occurrences.id, input.occurrenceId)))
    .limit(1);
  if (!occ) return;

  const instance = await ensureOccurrenceWorkflow(tx, input.tenantId, input.occurrenceId, {
    lock: true,
  });
  if (!instance || instance.closedAt !== null) return;

  const [transition] = await tx
    .select()
    .from(workflowTransitions)
    .where(
      and(
        eq(workflowTransitions.tenantId, input.tenantId),
        eq(workflowTransitions.versionId, instance.versionId),
        eq(workflowTransitions.fromStepId, instance.currentStepId),
        input.action === 'confirm'
          ? eq(workflowTransitions.trigger, 'citizen_confirm')
          : input.action === 'contest'
            ? eq(workflowTransitions.trigger, 'citizen_contest')
            : eq(workflowTransitions.key, 'cancelar'),
      ),
    )
    .limit(1);

  const now = new Date();
  if (!transition) {
    if (input.action === 'cancel') {
      await tx
        .update(occurrenceWorkflows)
        .set({ closedAt: now, currentDepartmentId: null, stepDueAt: null, updatedAt: now })
        .where(eq(occurrenceWorkflows.id, instance.id));
    }
    return;
  }

  const [toStep] = await tx
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.id, transition.toStepId))
    .limit(1);

  const toDepartmentId = toStep!.useCategoryDepartment
    ? occ.categoryDepartmentId
    : toStep!.departmentId;
  const stepDueAt = stepDueAtFrom(now, toStep!.slaDays, toStep!.stepType);
  const closedAt = toStep!.stepType === 'final' ? now : null;

  await tx
    .update(occurrenceWorkflows)
    .set({
      currentStepId: toStep!.id,
      currentDepartmentId: toDepartmentId,
      stepDueAt,
      enteredAt: now,
      closedAt,
      updatedAt: now,
    })
    .where(eq(occurrenceWorkflows.id, instance.id));

  await tx.insert(occurrenceStepEvents).values({
    tenantId: input.tenantId,
    instanceId: instance.id,
    occurrenceId: input.occurrenceId,
    fromStepId: instance.currentStepId,
    toStepId: toStep!.id,
    fromDepartmentId: instance.currentDepartmentId,
    toDepartmentId,
    transitionId: transition.id,
    transitionKey: transition.key,
    eventKind: 'transition',
    actorUserId: input.actorUserId,
    comment: input.comment ?? null,
    visibleToCitizen: transition.visibleToCitizen || toStep!.visibleToCitizen,
  });
}

/**
 * Reclassifica a categoria da ocorrência:
 * - Mesmo workflow: mantém a instância na etapa atual (atualizando o posto se for fluxo padrão).
 * - Outro workflow: cancela atividade ativa, encerra instância atual e abre nova na etapa inicial.
 */
export function reclassifyOccurrence(
  db: Database,
  identity: PanelIdentity,
  occurrenceId: string,
  body: ReclassifyBody,
): Promise<WorkflowEngineResult<ReclassifyResponse>> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [occ] = await tx
      .select({
        id: occurrences.id,
        status: occurrences.status,
        categoryId: occurrences.categoryId,
      })
      .from(occurrences)
      .where(and(eq(occurrences.tenantId, identity.tenantId), eq(occurrences.id, occurrenceId)))
      .for('update', { of: occurrences })
      .limit(1);
    if (!occ) return fail({ status: 404, code: 'occurrence_not_found' });
    if (
      occ.status === 'merged' ||
      occ.status === 'completed' ||
      occ.status === 'rejected' ||
      occ.status === 'cancelled'
    ) {
      return fail({ status: 409, code: 'occurrence_unavailable' });
    }
    if (occ.categoryId === body.categoryId) {
      return fail({ status: 422, code: 'same_category' });
    }

    const instance = await ensureOccurrenceWorkflow(tx, identity.tenantId, occurrenceId, {
      lock: true,
    });
    if (!instance || instance.closedAt !== null) {
      return fail({ status: 409, code: 'occurrence_unavailable' });
    }
    if (
      identity.role === 'manager' &&
      (instance.currentDepartmentId === null ||
        !identity.departmentIds?.includes(instance.currentDepartmentId))
    ) {
      return fail({ status: 403, code: 'forbidden_transition' });
    }

    const [targetCat] = await tx
      .select({
        id: categories.id,
        departmentId: categories.departmentId,
        active: categories.active,
      })
      .from(categories)
      .where(and(eq(categories.tenantId, identity.tenantId), eq(categories.id, body.categoryId)))
      .limit(1);
    if (!targetCat || !targetCat.active) {
      return fail({ status: 422, code: 'category_unavailable' });
    }

    const [oldVersion] = await tx
      .select({ workflowId: workflowVersions.workflowId })
      .from(workflowVersions)
      .where(eq(workflowVersions.id, instance.versionId))
      .limit(1);
    const [oldStep] = await tx
      .select()
      .from(workflowSteps)
      .where(eq(workflowSteps.id, instance.currentStepId))
      .limit(1);

    const targetWf = await resolvePublishedVersionForCategory(
      tx,
      identity.tenantId,
      body.categoryId,
    );

    // Atualiza a categoria da ocorrência (ON UPDATE CASCADE leva as solicitações junto).
    const now = new Date();
    await tx
      .update(occurrences)
      .set({ categoryId: body.categoryId, updatedAt: now })
      .where(and(eq(occurrences.tenantId, identity.tenantId), eq(occurrences.id, occurrenceId)));

    const workflowChanged = oldVersion!.workflowId !== targetWf.workflowId;

    if (!workflowChanged) {
      const nextDeptId = oldStep!.useCategoryDepartment
        ? targetCat.departmentId
        : instance.currentDepartmentId;
      if (nextDeptId !== instance.currentDepartmentId) {
        await tx
          .update(occurrenceWorkflows)
          .set({ currentDepartmentId: nextDeptId, updatedAt: now })
          .where(eq(occurrenceWorkflows.id, instance.id));
      }
      await tx.insert(occurrenceStepEvents).values({
        tenantId: identity.tenantId,
        instanceId: instance.id,
        occurrenceId,
        fromStepId: oldStep!.id,
        toStepId: oldStep!.id,
        fromDepartmentId: instance.currentDepartmentId,
        toDepartmentId: nextDeptId,
        eventKind: 'reclassify',
        actorUserId: identity.userId,
        comment: body.reason ?? null,
        details: {
          fromCategoryId: occ.categoryId,
          toCategoryId: body.categoryId,
          fromWorkflowId: oldVersion!.workflowId,
          toWorkflowId: targetWf.workflowId,
          workflowChanged: false,
        },
      });
      await tx.insert(statusEvents).values({
        tenantId: identity.tenantId,
        occurrenceId,
        fromStatus: occ.status,
        toStatus: occ.status,
        actorUserId: identity.userId,
        comment: body.reason ?? null,
        details: {
          reclassified: true,
          fromCategoryId: occ.categoryId,
          toCategoryId: body.categoryId,
          fromWorkflowId: oldVersion!.workflowId,
          toWorkflowId: targetWf.workflowId,
        },
      });
      return {
        ok: {
          occurrenceId,
          categoryId: body.categoryId,
          workflowChanged: false,
          instanceId: instance.id,
          currentStepId: oldStep!.id,
          currentStepName: oldStep!.name,
        },
      };
    }

    // Workflow diferente: cancela atividade ativa, encerra instância atual e abre nova.
    await cancelActiveWorkOrder(
      tx,
      identity.tenantId,
      occurrenceId,
      identity.userId,
      body.reason ?? 'Reclassificada para outra categoria',
    );
    await tx
      .update(occurrenceWorkflows)
      .set({ closedAt: now, updatedAt: now })
      .where(eq(occurrenceWorkflows.id, instance.id));

    const started = await startOccurrenceWorkflow(tx, {
      tenantId: identity.tenantId,
      occurrenceId,
      categoryId: body.categoryId,
      actorUserId: identity.userId,
      eventKind: 'reclassify',
      fromStepId: oldStep!.id,
      fromDepartmentId: instance.currentDepartmentId,
      comment: body.reason ?? null,
      details: {
        fromCategoryId: occ.categoryId,
        toCategoryId: body.categoryId,
        fromWorkflowId: oldVersion!.workflowId,
        toWorkflowId: targetWf.workflowId,
        workflowChanged: true,
      },
    });

    await syncPublicStatus(tx, {
      tenantId: identity.tenantId,
      occurrenceId,
      currentOccurrenceStatus: occ.status,
      toPublicStatus: started.step.publicStatus,
      actorUserId: identity.userId,
    });

    return {
      ok: {
        occurrenceId,
        categoryId: body.categoryId,
        workflowChanged: true,
        instanceId: started.instanceId,
        currentStepId: started.step.id,
        currentStepName: started.step.name,
      },
    };
  });
}

/**
 * Fila do posto (`GET /panel/stations/:id/queue`): ocorrências paradas em etapas do posto,
 * ordenadas pelo prazo interno da etapa (`step_due_at`, vencidas primeiro).
 */
export async function loadStationQueue(
  db: Database,
  identity: PanelIdentity,
  stationId: string,
  query: StationQueueQuery,
): Promise<StationQueueResponse | undefined> {
  if (
    identity.role === 'manager' &&
    (!identity.departmentIds || !identity.departmentIds.includes(stationId))
  ) {
    return undefined;
  }

  return withContext(db, panelDbContext(identity), async (tx) => {
    const [station] = await tx
      .select({ id: departments.id, name: departments.name })
      .from(departments)
      .where(and(eq(departments.tenantId, identity.tenantId), eq(departments.id, stationId)))
      .limit(1);
    if (!station) return undefined;

    const result = await tx.execute<{
      occurrence_id: string;
      protocol: string;
      category_id: string;
      category_name: string;
      icon: string | null;
      icon_group: IconGroup;
      address: string | null;
      workflow_name: string;
      step_id: string;
      step_key: string;
      step_name: string;
      step_type: WorkflowStepType;
      step_due_at_ms: number | null;
      entered_at_ms: number;
      opened_at_ms: number;
      request_count: number;
      has_risk: boolean;
      wo_id: string | null;
      wo_status: WorkOrderStatus | null;
      wo_team_name: string | null;
      total: string;
    }>(sql`
      SELECT q.*, count(*) OVER () AS total FROM (
        SELECT
          o.id AS occurrence_id,
          oldest.protocol,
          c.id AS category_id,
          c.name AS category_name,
          c.icon,
          c.icon_group,
          oldest.address,
          w.name AS workflow_name,
          ws.id AS step_id,
          ws.key AS step_key,
          ws.name AS step_name,
          ws.step_type,
          -- Prazo atual (relógio único do painel, panel/occurrences.ts currentDueAtSql): na etapa de
          -- campo com atividade datada, a data combinada com a equipe; senão, o prazo da etapa.
          (extract(epoch FROM CASE
            WHEN ws.step_type = 'field' AND wo.due_at IS NOT NULL THEN wo.due_at
            ELSE ow.step_due_at
          END) * 1000)::float8 AS step_due_at_ms,
          (extract(epoch FROM ow.entered_at) * 1000)::float8 AS entered_at_ms,
          (extract(epoch FROM oldest.opened_at) * 1000)::float8 AS opened_at_ms,
          oldest.request_count,
          ${occurrenceHasRiskSql(sql.raw('o'))} AS has_risk,
          wo.id AS wo_id,
          wo.status AS wo_status,
          wo.team_name AS wo_team_name
        FROM occurrence_workflows ow
        JOIN occurrences o ON o.tenant_id = ow.tenant_id AND o.id = ow.occurrence_id
        JOIN categories c ON c.tenant_id = o.tenant_id AND c.id = o.category_id
        JOIN workflow_versions wv ON wv.tenant_id = ow.tenant_id AND wv.id = ow.version_id
        JOIN workflows w ON w.tenant_id = wv.tenant_id AND w.id = wv.workflow_id
        JOIN workflow_steps ws ON ws.tenant_id = ow.tenant_id AND ws.id = ow.current_step_id
        CROSS JOIN LATERAL (
          SELECT r.protocol, r.address, r.created_at AS opened_at, count(*) OVER ()::int AS request_count
          FROM requests r
          WHERE r.tenant_id = o.tenant_id
            AND r.occurrence_id = o.id
            AND r.status <> 'cancelled'
          ORDER BY r.created_at, r.id
          LIMIT 1
        ) oldest
        LEFT JOIN LATERAL (
          SELECT w_ord.id, w_ord.status, w_ord.due_at, t.name AS team_name
          FROM work_orders w_ord
          JOIN teams t ON t.tenant_id = w_ord.tenant_id AND t.id = w_ord.team_id
          WHERE w_ord.tenant_id = o.tenant_id
            AND w_ord.occurrence_id = o.id
            AND w_ord.status IN (${sqlList(ACTIVE_WORK_ORDER_STATUSES)})
          ORDER BY w_ord.created_at DESC, w_ord.id DESC
          LIMIT 1
        ) wo ON true
        WHERE ow.tenant_id = ${identity.tenantId}
          AND ow.current_department_id = ${stationId}
          AND ow.closed_at IS NULL
          AND o.status <> 'merged'
          AND ${query.categoryId ? sql`o.category_id = ${query.categoryId}` : sql`true`}
          AND ${query.stepType ? sql`ws.step_type = ${query.stepType}` : sql`true`}
      ) q
      ORDER BY ${queueOrderSql(resolveQueueSort(query), {
        opened: sql.raw('opened_at_ms'),
        protocol: sql.raw('protocol'),
        id: sql.raw('occurrence_id'),
        due: sql.raw('step_due_at_ms'),
        stage: sql.raw('step_name'),
      })}
      LIMIT ${STATION_QUEUE_LIMIT}
    `);

    const rows = result.rows;
    return {
      stationId: station.id,
      stationName: station.name,
      total: rows.length === 0 ? 0 : Number(rows[0]!.total),
      items: rows.map((row) => ({
        occurrenceId: row.occurrence_id,
        protocol: row.protocol,
        categoryId: row.category_id,
        categoryName: row.category_name,
        icon: row.icon,
        iconGroup: row.icon_group,
        address: row.address,
        workflowName: row.workflow_name,
        stepId: row.step_id,
        stepKey: row.step_key,
        stepName: row.step_name,
        stepType: row.step_type,
        stepDueAt: row.step_due_at_ms === null ? null : new Date(row.step_due_at_ms).toISOString(),
        enteredAt: new Date(row.entered_at_ms).toISOString(),
        openedAt: new Date(row.opened_at_ms).toISOString(),
        requestCount: Number(row.request_count),
        hasRisk: row.has_risk,
        activeWorkOrder:
          row.wo_id && row.wo_status && row.wo_team_name
            ? { id: row.wo_id, status: row.wo_status, teamName: row.wo_team_name }
            : null,
      })),
    };
  });
}

/** Desenho somente leitura da versão publicada de um workflow (para gestor e tenant_admin). */
export async function loadPanelWorkflowReadOnly(
  db: Database,
  identity: PanelIdentity,
  workflowId: string,
  versionId?: string,
): Promise<PanelWorkflowReadOnly | undefined> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [wf] = await tx
      .select({ id: workflows.id, name: workflows.name })
      .from(workflows)
      .where(and(eq(workflows.tenantId, identity.tenantId), eq(workflows.id, workflowId)))
      .limit(1);
    if (!wf) return undefined;

    const [version] = await tx
      .select({ id: workflowVersions.id, versionNumber: workflowVersions.versionNumber })
      .from(workflowVersions)
      .where(
        and(
          eq(workflowVersions.tenantId, identity.tenantId),
          eq(workflowVersions.workflowId, workflowId),
          versionId ? eq(workflowVersions.id, versionId) : eq(workflowVersions.status, 'published'),
        ),
      )
      .limit(1);
    if (!version) return undefined;

    const stepRows = await tx
      .select({
        id: workflowSteps.id,
        key: workflowSteps.key,
        name: workflowSteps.name,
        stepType: workflowSteps.stepType,
        departmentId: workflowSteps.departmentId,
        departmentName: departments.name,
        useCategoryDepartment: workflowSteps.useCategoryDepartment,
        publicStatus: workflowSteps.publicStatus,
        slaDays: workflowSteps.slaDays,
        isInitial: workflowSteps.isInitial,
        visibleToCitizen: workflowSteps.visibleToCitizen,
        position: workflowSteps.position,
        sortOrder: workflowSteps.sortOrder,
      })
      .from(workflowSteps)
      .leftJoin(departments, eq(departments.id, workflowSteps.departmentId))
      .where(
        and(eq(workflowSteps.tenantId, identity.tenantId), eq(workflowSteps.versionId, version.id)),
      )
      .orderBy(asc(workflowSteps.sortOrder), asc(workflowSteps.key));

    const stepKeyById = new Map(stepRows.map((s) => [s.id, s.key]));
    const txRows = await tx
      .select()
      .from(workflowTransitions)
      .where(
        and(
          eq(workflowTransitions.tenantId, identity.tenantId),
          eq(workflowTransitions.versionId, version.id),
        ),
      )
      .orderBy(asc(workflowTransitions.sortOrder), asc(workflowTransitions.key));

    return {
      workflowId: wf.id,
      workflowName: wf.name,
      versionId: version.id,
      versionNumber: version.versionNumber,
      steps: stepRows.map((s) => ({
        ...s,
        departmentName: s.departmentName ?? null,
        position: s.position ?? null,
      })),
      transitions: txRows.map((t) => ({
        id: t.id,
        key: t.key,
        label: t.label,
        fromStepId: t.fromStepId,
        fromStepKey: stepKeyById.get(t.fromStepId) ?? '',
        toStepId: t.toStepId,
        toStepKey: stepKeyById.get(t.toStepId) ?? '',
        trigger: t.trigger,
        allowedActors: t.allowedActors as WorkflowTransitionActor[],
        requirements: t.requirements,
        visibleToCitizen: t.visibleToCitizen,
        autoAfterDays: t.autoAfterDays,
        sortOrder: t.sortOrder,
      })),
    };
  });
}

/**
 * Encerra a instância ativa de workflow de uma ocorrência que foi absorvida em uma junção (`merge`).
 */
export async function closeWorkflowOnMerge(
  tx: Transaction,
  tenantId: string,
  absorbedOccurrenceId: string,
  survivorOccurrenceId: string,
  actorUserId: string,
): Promise<void> {
  const [instance] = await tx
    .select()
    .from(occurrenceWorkflows)
    .where(
      and(
        eq(occurrenceWorkflows.tenantId, tenantId),
        eq(occurrenceWorkflows.occurrenceId, absorbedOccurrenceId),
        sql`${occurrenceWorkflows.closedAt} is null`,
      ),
    )
    .for('update')
    .limit(1);
  if (!instance) return;
  const now = new Date();
  await tx
    .update(occurrenceWorkflows)
    .set({ closedAt: now, currentDepartmentId: null, stepDueAt: null, updatedAt: now })
    .where(eq(occurrenceWorkflows.id, instance.id));
  await tx.insert(occurrenceStepEvents).values({
    tenantId,
    instanceId: instance.id,
    occurrenceId: absorbedOccurrenceId,
    fromStepId: instance.currentStepId,
    fromDepartmentId: instance.currentDepartmentId,
    eventKind: 'transition',
    transitionKey: 'merge',
    actorUserId,
    details: { mergedIntoId: survivorOccurrenceId },
  });
}

/**
 * Avança a instância do workflow quando uma ação clássica do painel (`/assign`, `/reject`,
 * `/publish`, `/rework`, `/reschedule`, `/reassign`) já moveu a ocorrência/atividade no fluxo
 * padrão, mantendo `occurrence_workflows` e `occurrence_step_events` 100% sincronizados.
 */
export async function syncWorkflowTransition(
  tx: Transaction,
  input: {
    tenantId: string;
    occurrenceId: string;
    /** Só as chaves que o Fluxo padrão reserva para os botões do painel. */
    transitionKey: PanelTransitionKey;
    actorUserId: string;
    comment?: string | null;
    /** Marcadores do histórico (ex.: a entrada no roteiro, #13). */
    details?: Record<string, unknown>;
  },
): Promise<void> {
  const [occ] = await tx
    .select({ categoryDepartmentId: categories.departmentId })
    .from(occurrences)
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .where(and(eq(occurrences.tenantId, input.tenantId), eq(occurrences.id, input.occurrenceId)))
    .limit(1);
  if (!occ) return;

  const instance = await ensureOccurrenceWorkflow(tx, input.tenantId, input.occurrenceId, {
    lock: true,
  });
  if (!instance || instance.closedAt !== null) return;

  const [transition] = await tx
    .select()
    .from(workflowTransitions)
    .where(
      and(
        eq(workflowTransitions.tenantId, input.tenantId),
        eq(workflowTransitions.versionId, instance.versionId),
        eq(workflowTransitions.fromStepId, instance.currentStepId),
        eq(workflowTransitions.key, input.transitionKey),
      ),
    )
    .limit(1);
  if (!transition) return;

  const [toStep] = await tx
    .select()
    .from(workflowSteps)
    .where(eq(workflowSteps.id, transition.toStepId))
    .limit(1);
  if (!toStep) return;

  const now = new Date();
  const toDepartmentId = toStep.useCategoryDepartment
    ? occ.categoryDepartmentId
    : toStep.departmentId;
  const stepDueAt = stepDueAtFrom(now, toStep.slaDays, toStep.stepType);
  const closedAt = toStep.stepType === 'final' ? now : null;

  await tx
    .update(occurrenceWorkflows)
    .set({
      currentStepId: toStep.id,
      currentDepartmentId: toDepartmentId,
      stepDueAt,
      enteredAt: now,
      closedAt,
      updatedAt: now,
    })
    .where(eq(occurrenceWorkflows.id, instance.id));

  await tx.insert(occurrenceStepEvents).values({
    tenantId: input.tenantId,
    instanceId: instance.id,
    occurrenceId: input.occurrenceId,
    fromStepId: instance.currentStepId,
    toStepId: toStep.id,
    fromDepartmentId: instance.currentDepartmentId,
    toDepartmentId,
    transitionId: transition.id,
    transitionKey: transition.key,
    eventKind: 'transition',
    actorUserId: input.actorUserId,
    comment: input.comment ?? null,
    visibleToCitizen: transition.visibleToCitizen || toStep.visibleToCitizen,
    details: input.details ?? null,
  });
}
