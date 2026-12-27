import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  ACTIVE_WORK_ORDER_STATUSES,
  EMPTY_TRANSITION_REQUIREMENTS,
  FINAL_REQUEST_STATUSES,
  PUBLIC_STATUS_TO_OCCURRENCE_STATUS,
  apiErrorSchema,
  categoryRowSchema,
  categoryWorkflowUpdateBodySchema,
  findGraphStructureIssues,
  migrateInstancesBodySchema,
  migrateInstancesResponseSchema,
  toCloneDefinition,
  validateWorkflowDefinition,
  versionActiveStepsResponseSchema,
  workflowCloneBodySchema,
  workflowCreateBodySchema,
  workflowDetailSchema,
  workflowDraftSaveBodySchema,
  workflowValidationIssueSchema,
  workflowValidationResultSchema,
  workflowsResponseSchema,
  type WorkflowDefinitionInput,
  type WorkflowDetail,
  type WorkflowSummary,
  type WorkflowTransitionActor,
  type WorkflowValidationIssue,
  type WorkflowVersionDetail,
} from '@alocidadao/shared';
import { and, asc, desc, eq, inArray, isNull, notInArray, sql } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { WORKFLOW_NAME_CONSTRAINT, isUniqueViolation, violatedConstraint } from '../db-errors.js';
import { Refusal } from '../panel/actions.js';
import { loadCategories } from '../panel/admin.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';
import { staffPanelIdentity } from './tenant-lists.js';

const {
  categories,
  departments,
  occurrenceStepEvents,
  occurrenceWorkflows,
  occurrences,
  requests,
  statusEvents,
  tenants,
  users,
  workOrders,
  workflowSteps,
  workflowTransitions,
  workflowVersions,
  workflows,
} = schema;

const DAY_MS = 24 * 60 * 60 * 1000;

const tenantParamsSchema = z.object({ id: z.uuid() });
const workflowParamsSchema = z.object({ id: z.uuid(), workflowId: z.uuid() });
const versionParamsSchema = z.object({ id: z.uuid(), workflowId: z.uuid(), versionId: z.uuid() });
const categoryParamsSchema = z.object({ id: z.uuid(), categoryId: z.uuid() });

const staffErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
} as const;

const publishErrorSchema = apiErrorSchema.extend({
  issues: z.array(workflowValidationIssueSchema).optional(),
});

export type WorkflowRefusal =
  | {
      status: 404;
      code:
        | 'tenant_not_found'
        | 'workflow_not_found'
        | 'draft_not_found'
        | 'category_not_found'
        | 'version_not_found';
    }
  | {
      status: 409;
      code: 'workflow_name_taken' | 'draft_already_exists' | 'cannot_discard_default_only_version';
    }
  | {
      status: 422;
      code:
        | 'workflow_invalid'
        | 'workflow_not_published'
        | 'invalid_step_reference'
        | 'invalid_migration_target'
        | 'incomplete_step_mapping';
      issues?: WorkflowValidationIssue[];
    };

export async function ensureTenant(tx: Transaction, tenantId: string): Promise<void> {
  const [tenant] = await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!tenant) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'tenant_not_found' });
}

export async function loadTenantStationsForValidation(tx: Transaction, tenantId: string) {
  const result = await tx.execute<{ id: string; active: boolean; team_count: number }>(sql`
    SELECT d.id, d.active,
      (SELECT count(*)::int FROM teams t
        WHERE t.tenant_id = d.tenant_id AND t.department_id = d.id AND t.active) AS team_count
    FROM departments d
    WHERE d.tenant_id = ${tenantId}
  `);
  return result.rows.map((row) => ({
    id: row.id,
    active: row.active,
    teamCount: Number(row.team_count),
  }));
}

export async function replaceVersionGraph(
  tx: Transaction,
  tenantId: string,
  versionId: string,
  definition: WorkflowDefinitionInput,
): Promise<void> {
  // Confere antes de gravar: senão a unique de transição estoura como 500 sem dizer o motivo.
  const structureIssues = findGraphStructureIssues(definition.steps, definition.transitions);
  if (structureIssues.length > 0) {
    throw new Refusal<WorkflowRefusal>({
      status: 422,
      code: 'invalid_step_reference',
      issues: structureIssues,
    });
  }

  await tx
    .delete(workflowTransitions)
    .where(
      and(eq(workflowTransitions.tenantId, tenantId), eq(workflowTransitions.versionId, versionId)),
    );
  await tx
    .delete(workflowSteps)
    .where(and(eq(workflowSteps.tenantId, tenantId), eq(workflowSteps.versionId, versionId)));

  const insertedSteps = await tx
    .insert(workflowSteps)
    .values(
      definition.steps.map((step, index) => ({
        tenantId,
        versionId,
        key: step.key,
        name: step.name,
        stepType: step.stepType,
        departmentId: step.useCategoryDepartment ? null : step.departmentId,
        useCategoryDepartment: step.useCategoryDepartment,
        publicStatus: step.publicStatus,
        slaDays: step.slaDays,
        isInitial: step.isInitial,
        visibleToCitizen: step.visibleToCitizen,
        position: step.position,
        sortOrder: step.sortOrder ?? index,
      })),
    )
    .returning({ id: workflowSteps.id, key: workflowSteps.key });

  const stepIdByKey = new Map(insertedSteps.map((s) => [s.key, s.id]));

  if (definition.transitions.length > 0) {
    const transitionValues = definition.transitions.map((t, index) => {
      const fromStepId = stepIdByKey.get(t.fromStepKey);
      const toStepId = stepIdByKey.get(t.toStepKey);
      if (!fromStepId || !toStepId) {
        // findGraphStructureIssues já recusou referências inexistentes; chegar aqui é bug.
        throw new Error(`Transição "${t.key}" sem etapa gravada para origem ou destino.`);
      }
      return {
        tenantId,
        versionId,
        key: t.key,
        label: t.label,
        fromStepId,
        toStepId,
        trigger: t.trigger,
        allowedActors: t.allowedActors,
        requirements: t.requirements,
        visibleToCitizen: t.visibleToCitizen,
        autoAfterDays: t.autoAfterDays,
        sortOrder: t.sortOrder ?? index,
      };
    });
    await tx.insert(workflowTransitions).values(transitionValues);
  }
}

export async function loadWorkflowDetail(
  tx: Transaction,
  tenantId: string,
  workflowId: string,
): Promise<WorkflowDetail | undefined> {
  const [wf] = await tx
    .select()
    .from(workflows)
    .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
    .limit(1);
  if (!wf) return undefined;

  const catRows = await tx
    .select({ id: categories.id, name: categories.name })
    .from(categories)
    .where(
      wf.isDefault
        ? and(
            eq(categories.tenantId, tenantId),
            sql`(${categories.workflowId} = ${wf.id} or ${categories.workflowId} is null)`,
          )
        : and(eq(categories.tenantId, tenantId), eq(categories.workflowId, wf.id)),
    )
    .orderBy(asc(categories.name));

  const versionRows = await tx
    .select({
      id: workflowVersions.id,
      versionNumber: workflowVersions.versionNumber,
      status: workflowVersions.status,
      publishedAt: workflowVersions.publishedAt,
      publishedByName: users.name,
      activeInstanceCount: sql<number>`(
        select count(*)::int from occurrence_workflows ow
        where ow.tenant_id = ${workflowVersions.tenantId}
          and ow.version_id = ${workflowVersions.id}
          and ow.closed_at is null
      )`,
    })
    .from(workflowVersions)
    .leftJoin(users, eq(users.id, workflowVersions.publishedBy))
    .where(and(eq(workflowVersions.tenantId, tenantId), eq(workflowVersions.workflowId, wf.id)))
    .orderBy(desc(workflowVersions.versionNumber));

  const versionIds = versionRows.map((v) => v.id);
  const stepRows =
    versionIds.length === 0
      ? []
      : await tx
          .select({
            id: workflowSteps.id,
            versionId: workflowSteps.versionId,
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
            and(eq(workflowSteps.tenantId, tenantId), inArray(workflowSteps.versionId, versionIds)),
          )
          .orderBy(asc(workflowSteps.sortOrder), asc(workflowSteps.key));

  const transitionRows =
    versionIds.length === 0
      ? []
      : await tx
          .select({
            id: workflowTransitions.id,
            versionId: workflowTransitions.versionId,
            key: workflowTransitions.key,
            label: workflowTransitions.label,
            fromStepId: workflowTransitions.fromStepId,
            toStepId: workflowTransitions.toStepId,
            trigger: workflowTransitions.trigger,
            allowedActors: workflowTransitions.allowedActors,
            requirements: workflowTransitions.requirements,
            visibleToCitizen: workflowTransitions.visibleToCitizen,
            autoAfterDays: workflowTransitions.autoAfterDays,
            sortOrder: workflowTransitions.sortOrder,
          })
          .from(workflowTransitions)
          .where(
            and(
              eq(workflowTransitions.tenantId, tenantId),
              inArray(workflowTransitions.versionId, versionIds),
            ),
          )
          .orderBy(asc(workflowTransitions.sortOrder), asc(workflowTransitions.key));

  const stepKeyById = new Map(stepRows.map((s) => [s.id, s.key]));

  const versions: WorkflowVersionDetail[] = versionRows.map((v) => ({
    id: v.id,
    versionNumber: v.versionNumber,
    status: v.status,
    publishedAt: v.publishedAt ? v.publishedAt.toISOString() : null,
    publishedByName: v.publishedByName ?? null,
    activeInstanceCount: Number(v.activeInstanceCount),
    steps: stepRows
      .filter((s) => s.versionId === v.id)
      .map(({ versionId: _v, ...step }) => ({
        ...step,
        departmentName: step.departmentName ?? null,
      })),
    transitions: transitionRows
      .filter((t) => t.versionId === v.id)
      .map(({ versionId: _v, ...t }) => ({
        ...t,
        allowedActors: t.allowedActors as WorkflowTransitionActor[],
        fromStepKey: stepKeyById.get(t.fromStepId) ?? '',
        toStepKey: stepKeyById.get(t.toStepId) ?? '',
      })),
  }));

  return {
    id: wf.id,
    name: wf.name,
    description: wf.description,
    isDefault: wf.isDefault,
    sourceTemplateVersionId: wf.sourceTemplateVersionId,
    categories: catRows,
    versions,
  };
}

function versionToDefinition(version: WorkflowVersionDetail): WorkflowDefinitionInput {
  return {
    steps: version.steps.map((s) => ({
      key: s.key,
      name: s.name,
      stepType: s.stepType,
      departmentId: s.departmentId,
      useCategoryDepartment: s.useCategoryDepartment,
      publicStatus: s.publicStatus,
      slaDays: s.slaDays,
      isInitial: s.isInitial,
      visibleToCitizen: s.visibleToCitizen,
      position: s.position,
      sortOrder: s.sortOrder,
    })),
    transitions: version.transitions.map((t) => ({
      key: t.key,
      label: t.label,
      fromStepKey: t.fromStepKey,
      toStepKey: t.toStepKey,
      trigger: t.trigger,
      allowedActors: t.allowedActors,
      requirements: t.requirements,
      visibleToCitizen: t.visibleToCitizen,
      autoAfterDays: t.autoAfterDays,
      sortOrder: t.sortOrder,
    })),
  };
}

/** Cria um workflow comum (não padrão) com a v1 em rascunho, ainda sem etapas. */
async function insertDraftWorkflow(
  tx: Transaction,
  tenantId: string,
  body: { name: string; description: string | null },
): Promise<{ workflowId: string; versionId: string }> {
  const [workflow] = await tx
    .insert(workflows)
    .values({ tenantId, name: body.name, description: body.description, isDefault: false })
    .returning({ id: workflows.id });
  const [version] = await tx
    .insert(workflowVersions)
    .values({ tenantId, workflowId: workflow!.id, versionNumber: 1, status: 'draft' })
    .returning({ id: workflowVersions.id });
  return { workflowId: workflow!.id, versionId: version!.id };
}

async function listWorkflows(tx: Transaction, tenantId: string): Promise<WorkflowSummary[]> {
  const wfRows = await tx
    .select()
    .from(workflows)
    .where(eq(workflows.tenantId, tenantId))
    .orderBy(desc(workflows.isDefault), asc(workflows.name));

  if (wfRows.length === 0) return [];

  const wfIds = wfRows.map((w) => w.id);
  const versionRows = await tx
    .select({
      workflowId: workflowVersions.workflowId,
      versionId: workflowVersions.id,
      versionNumber: workflowVersions.versionNumber,
      status: workflowVersions.status,
      activeInstanceCount: sql<number>`(
        select count(*)::int from occurrence_workflows ow
        where ow.tenant_id = ${workflowVersions.tenantId}
          and ow.version_id = ${workflowVersions.id}
          and ow.closed_at is null
      )`,
    })
    .from(workflowVersions)
    .where(
      and(eq(workflowVersions.tenantId, tenantId), inArray(workflowVersions.workflowId, wfIds)),
    )
    .orderBy(desc(workflowVersions.versionNumber));

  const catRows = await tx
    .select({ id: categories.id, name: categories.name, workflowId: categories.workflowId })
    .from(categories)
    .where(eq(categories.tenantId, tenantId))
    .orderBy(asc(categories.name));

  return wfRows.map((wf) => {
    const versions = versionRows
      .filter((v) => v.workflowId === wf.id)
      .map((v) => ({
        versionId: v.versionId,
        versionNumber: v.versionNumber,
        status: v.status,
        activeInstanceCount: Number(v.activeInstanceCount),
      }));
    const published = versions.find((v) => v.status === 'published');
    const hasDraft = versions.some((v) => v.status === 'draft');
    const linkedCategories = catRows
      .filter((c) =>
        wf.isDefault ? c.workflowId === wf.id || c.workflowId === null : c.workflowId === wf.id,
      )
      .map((c) => ({ id: c.id, name: c.name }));

    return {
      id: wf.id,
      name: wf.name,
      description: wf.description,
      isDefault: wf.isDefault,
      sourceTemplateVersionId: wf.sourceTemplateVersionId,
      publishedVersionNumber: published?.versionNumber ?? null,
      hasDraft,
      categories: linkedCategories,
      versions,
    };
  });
}

/** Rotas de gestão de workflows, rascunhos, validação, publicação e vínculo com categorias. */
export function registerBackofficeWorkflowRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/backoffice/tenants/:id/workflows',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        response: { 200: workflowsResponseSchema, ...staffErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const tenantId = request.params.id;
      try {
        const items = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          return listWorkflows(tx, tenantId);
        });
        return { items };
      } catch (error) {
        if (error instanceof Refusal) {
          return reply.code(404).send({ code: 'tenant_not_found' });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/tenants/:id/workflows',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        body: workflowCreateBodySchema,
        response: {
          201: workflowDetailSchema,
          ...staffErrors,
          409: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const tenantId = request.params.id;
      const body = request.body;

      try {
        const detail = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);

          const [central] = await tx
            .select({ id: departments.id })
            .from(departments)
            .where(and(eq(departments.tenantId, tenantId), eq(departments.active, true)))
            .orderBy(sql`(${departments.kind} = 'central') desc`, asc(departments.name))
            .limit(1);

          const { workflowId: createdId, versionId: draftVersionId } = await insertDraftWorkflow(
            tx,
            tenantId,
            body,
          );

          await replaceVersionGraph(tx, tenantId, draftVersionId, {
            steps: [
              {
                key: 'triagem',
                name: 'Triagem inicial',
                stepType: 'review',
                departmentId: central?.id ?? null,
                useCategoryDepartment: false,
                publicStatus: 'open',
                slaDays: 2,
                isInitial: true,
                visibleToCitizen: false,
                position: { x: 0, y: 120 },
                sortOrder: 0,
              },
              {
                key: 'concluida',
                name: 'Concluída',
                stepType: 'final',
                departmentId: null,
                useCategoryDepartment: false,
                publicStatus: 'completed',
                slaDays: null,
                isInitial: false,
                visibleToCitizen: false,
                position: { x: 320, y: 120 },
                sortOrder: 1,
              },
            ],
            transitions: [
              {
                key: 'concluir',
                label: 'Concluir atendimento',
                fromStepKey: 'triagem',
                toStepKey: 'concluida',
                trigger: 'manual',
                allowedActors: ['manager', 'tenant_admin'],
                requirements: EMPTY_TRANSITION_REQUIREMENTS,
                visibleToCitizen: false,
                autoAfterDays: null,
                sortOrder: 0,
              },
            ],
          });

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.create',
              targetType: 'workflow',
              targetId: createdId,
            },
          );

          return (await loadWorkflowDetail(tx, tenantId, createdId))!;
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 409) return reply.code(409).send({ code: ref.code });
        }
        if (isUniqueViolation(error) && violatedConstraint(error) === WORKFLOW_NAME_CONSTRAINT) {
          return reply.code(409).send({ code: 'workflow_name_taken' });
        }
        throw error;
      }
    },
  );

  /**
   * Clona um workflow da prefeitura: cria outro com a v1 em rascunho e a cópia do grafo do
   * original (o rascunho, se houver; senão, a versão publicada). Não publica, não vincula
   * categoria e não altera o original.
   */
  app.post(
    '/backoffice/tenants/:id/workflows/:workflowId/clone',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        body: workflowCloneBodySchema,
        response: {
          201: workflowDetailSchema,
          ...staffErrors,
          409: apiErrorSchema,
          422: publishErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;
      const body = request.body;

      try {
        const detail = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);

          // Trava compartilhada: salvar, publicar e descartar o rascunho travam esta linha para
          // escrever, então a leitura do grafo (várias consultas) não pega uma gravação no meio.
          const [locked] = await tx
            .select({ id: workflows.id })
            .from(workflows)
            .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
            .for('share')
            .limit(1);
          const original = locked ? await loadWorkflowDetail(tx, tenantId, workflowId) : undefined;
          if (!original) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });
          }
          const source =
            original.versions.find((v) => v.status === 'draft') ??
            original.versions.find((v) => v.status === 'published');
          if (!source) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'version_not_found' });
          }

          const { workflowId: createdId, versionId: draftVersionId } = await insertDraftWorkflow(
            tx,
            tenantId,
            body,
          );

          await replaceVersionGraph(
            tx,
            tenantId,
            draftVersionId,
            toCloneDefinition(versionToDefinition(source)),
          );

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.clone',
              targetType: 'workflow',
              targetId: createdId,
              details: { sourceWorkflowId: original.id, sourceVersionId: source.id },
            },
          );

          return (await loadWorkflowDetail(tx, tenantId, createdId))!;
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 422) {
            return reply.code(422).send({ code: ref.code, issues: ref.issues });
          }
        }
        if (isUniqueViolation(error) && violatedConstraint(error) === WORKFLOW_NAME_CONSTRAINT) {
          return reply.code(409).send({ code: 'workflow_name_taken' });
        }
        throw error;
      }
    },
  );

  app.get(
    '/backoffice/tenants/:id/workflows/:workflowId',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        response: { 200: workflowDetailSchema, ...staffErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;
      try {
        const detail = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const found = await loadWorkflowDetail(tx, tenantId, workflowId);
          if (!found) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });
          }
          return found;
        });
        return detail;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          return reply.code(404).send({ code: ref.code });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/tenants/:id/workflows/:workflowId/draft',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        response: { 201: workflowDetailSchema, ...staffErrors, 409: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;
      try {
        const detail = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const current = await loadWorkflowDetail(tx, tenantId, workflowId);
          if (!current) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });
          }
          if (current.versions.some((v) => v.status === 'draft')) {
            throw new Refusal<WorkflowRefusal>({ status: 409, code: 'draft_already_exists' });
          }

          const latest = current.versions[0];
          const nextNumber = (latest?.versionNumber ?? 0) + 1;

          const [draft] = await tx
            .insert(workflowVersions)
            .values({
              tenantId,
              workflowId,
              versionNumber: nextNumber,
              status: 'draft',
            })
            .returning();

          if (latest) {
            await replaceVersionGraph(tx, tenantId, draft!.id, versionToDefinition(latest));
          }

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.draft_save',
              targetType: 'workflow',
              targetId: workflowId,
            },
          );

          return (await loadWorkflowDetail(tx, tenantId, workflowId))!;
        });
        return reply.code(201).send(detail);
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 409) return reply.code(409).send({ code: ref.code });
        }
        throw error;
      }
    },
  );

  app.put(
    '/backoffice/tenants/:id/workflows/:workflowId/draft',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        body: workflowDraftSaveBodySchema,
        response: {
          200: workflowDetailSchema,
          ...staffErrors,
          409: apiErrorSchema,
          422: publishErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;
      const body = request.body;

      try {
        const detail = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const [wf] = await tx
            .select()
            .from(workflows)
            .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
            .for('update')
            .limit(1);
          if (!wf) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });

          const [draft] = await tx
            .select()
            .from(workflowVersions)
            .where(
              and(
                eq(workflowVersions.tenantId, tenantId),
                eq(workflowVersions.workflowId, workflowId),
                eq(workflowVersions.status, 'draft'),
              ),
            )
            .for('update')
            .limit(1);
          if (!draft) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'draft_not_found' });

          if (body.name !== undefined || body.description !== undefined) {
            await tx
              .update(workflows)
              .set({
                ...(body.name !== undefined ? { name: body.name } : {}),
                ...(body.description !== undefined ? { description: body.description } : {}),
                updatedAt: new Date(),
              })
              .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)));
          }

          await replaceVersionGraph(tx, tenantId, draft.id, {
            steps: body.steps,
            transitions: body.transitions,
          });

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.draft_save',
              targetType: 'workflow',
              targetId: workflowId,
            },
          );

          return (await loadWorkflowDetail(tx, tenantId, workflowId))!;
        });
        return detail;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 409) return reply.code(409).send({ code: ref.code });
          return reply.code(422).send({ code: ref.code, issues: ref.issues });
        }
        if (isUniqueViolation(error) && violatedConstraint(error) === WORKFLOW_NAME_CONSTRAINT) {
          return reply.code(409).send({ code: 'workflow_name_taken' });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/tenants/:id/workflows/:workflowId/validate',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        response: { 200: workflowValidationResultSchema, ...staffErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;
      try {
        const result = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const detail = await loadWorkflowDetail(tx, tenantId, workflowId);
          if (!detail) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });
          }
          const targetVersion =
            detail.versions.find((v) => v.status === 'draft') ??
            detail.versions.find((v) => v.status === 'published');
          if (!targetVersion) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'draft_not_found' });
          }
          const stationInfo = await loadTenantStationsForValidation(tx, tenantId);
          return validateWorkflowDefinition(versionToDefinition(targetVersion), {
            departments: stationInfo,
            isDefaultWorkflow: detail.isDefault,
          });
        });
        return result;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          return reply.code(404).send({ code: ref.code });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/tenants/:id/workflows/:workflowId/publish',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        response: {
          200: workflowDetailSchema,
          ...staffErrors,
          422: publishErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;

      try {
        const published = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const [wf] = await tx
            .select()
            .from(workflows)
            .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
            .for('update')
            .limit(1);
          if (!wf) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });

          const detail = await loadWorkflowDetail(tx, tenantId, workflowId);
          const draft = detail!.versions.find((v) => v.status === 'draft');
          if (!draft) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'draft_not_found' });

          const stationInfo = await loadTenantStationsForValidation(tx, tenantId);
          const validation = validateWorkflowDefinition(versionToDefinition(draft), {
            departments: stationInfo,
            isDefaultWorkflow: wf.isDefault,
          });
          if (!validation.valid) {
            throw new Refusal<WorkflowRefusal>({
              status: 422,
              code: 'workflow_invalid',
              issues: validation.issues,
            });
          }

          await tx
            .update(workflowVersions)
            .set({ status: 'archived' })
            .where(
              and(
                eq(workflowVersions.tenantId, tenantId),
                eq(workflowVersions.workflowId, workflowId),
                eq(workflowVersions.status, 'published'),
              ),
            );

          await tx
            .update(workflowVersions)
            .set({
              status: 'published',
              publishedAt: new Date(),
              publishedBy: staff.userId,
            })
            .where(and(eq(workflowVersions.tenantId, tenantId), eq(workflowVersions.id, draft.id)));

          await tx
            .update(workflows)
            .set({ updatedAt: new Date() })
            .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)));

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.publish',
              targetType: 'workflow',
              targetId: workflowId,
            },
          );

          return (await loadWorkflowDetail(tx, tenantId, workflowId))!;
        });
        return published;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 422) {
            return reply.code(422).send({ code: ref.code, issues: ref.issues });
          }
        }
        throw error;
      }
    },
  );

  app.delete(
    '/backoffice/tenants/:id/workflows/:workflowId/draft',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        response: {
          204: z.null(),
          ...staffErrors,
          409: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;

      try {
        await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const [wf] = await tx
            .select()
            .from(workflows)
            .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
            .for('update')
            .limit(1);
          if (!wf) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });

          const versions = await tx
            .select({ id: workflowVersions.id, status: workflowVersions.status })
            .from(workflowVersions)
            .where(
              and(
                eq(workflowVersions.tenantId, tenantId),
                eq(workflowVersions.workflowId, workflowId),
              ),
            );
          const draft = versions.find((v) => v.status === 'draft');
          if (!draft) throw new Refusal<WorkflowRefusal>({ status: 404, code: 'draft_not_found' });

          if (versions.length === 1 && wf.isDefault) {
            throw new Refusal<WorkflowRefusal>({
              status: 409,
              code: 'cannot_discard_default_only_version',
            });
          }

          await tx
            .delete(workflowVersions)
            .where(and(eq(workflowVersions.tenantId, tenantId), eq(workflowVersions.id, draft.id)));

          if (versions.length === 1) {
            await tx
              .delete(workflows)
              .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)));
          }

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.draft_discard',
              targetType: 'workflow',
              targetId: workflowId,
              // Descartar o único rascunho apaga o workflow: o nome fica no evento, para a
              // auditoria ainda dizer qual era (A320).
              details: { targetName: wf.name },
            },
          );
        });
        return reply.code(204).send(null);
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 409) return reply.code(409).send({ code: ref.code });
        }
        throw error;
      }
    },
  );

  app.patch(
    '/backoffice/tenants/:id/categories/:categoryId/workflow',
    {
      preHandler,
      schema: {
        params: categoryParamsSchema,
        body: categoryWorkflowUpdateBodySchema,
        response: {
          200: categoryRowSchema,
          ...staffErrors,
          422: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, categoryId } = request.params;
      const { workflowId } = request.body;

      try {
        await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const [cat] = await tx
            .select({ id: categories.id })
            .from(categories)
            .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)))
            .limit(1);
          if (!cat) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'category_not_found' });
          }

          if (workflowId !== null) {
            const [wf] = await tx
              .select({ id: workflows.id })
              .from(workflows)
              .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
              .limit(1);
            if (!wf) {
              throw new Refusal<WorkflowRefusal>({ status: 404, code: 'workflow_not_found' });
            }
            const [pub] = await tx
              .select({ id: workflowVersions.id })
              .from(workflowVersions)
              .where(
                and(
                  eq(workflowVersions.tenantId, tenantId),
                  eq(workflowVersions.workflowId, workflowId),
                  eq(workflowVersions.status, 'published'),
                ),
              )
              .limit(1);
            if (!pub) {
              throw new Refusal<WorkflowRefusal>({
                status: 422,
                code: 'workflow_not_published',
              });
            }
          }

          await tx
            .update(categories)
            .set({ workflowId })
            .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)));

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'category.workflow_update',
              targetType: 'category',
              targetId: categoryId,
            },
          );
        });

        const identity = staffPanelIdentity(staff, tenantId);
        const { items } = await loadCategories(db, identity);
        const updated = items.find((c) => c.id === categoryId)!;
        return updated;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 422) return reply.code(422).send({ code: ref.code });
        }
        throw error;
      }
    },
  );

  app.get(
    '/backoffice/tenants/:id/workflows/:workflowId/versions/:versionId/active-steps',
    {
      preHandler,
      schema: {
        params: versionParamsSchema,
        response: { 200: versionActiveStepsResponseSchema, ...staffErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const { id: tenantId, workflowId, versionId } = request.params;

      try {
        const result = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const [ver] = await tx
            .select({ id: workflowVersions.id, versionNumber: workflowVersions.versionNumber })
            .from(workflowVersions)
            .where(
              and(
                eq(workflowVersions.tenantId, tenantId),
                eq(workflowVersions.workflowId, workflowId),
                eq(workflowVersions.id, versionId),
              ),
            )
            .limit(1);
          if (!ver) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'version_not_found' });
          }

          const rows = await tx
            .select({
              stepId: workflowSteps.id,
              stepKey: workflowSteps.key,
              stepName: workflowSteps.name,
              stepType: workflowSteps.stepType,
              departmentName: departments.name,
              activeCount: sql<number>`count(${occurrenceWorkflows.id})::int`,
            })
            .from(occurrenceWorkflows)
            .innerJoin(workflowSteps, eq(workflowSteps.id, occurrenceWorkflows.currentStepId))
            .leftJoin(departments, eq(departments.id, workflowSteps.departmentId))
            .where(
              and(
                eq(occurrenceWorkflows.tenantId, tenantId),
                eq(occurrenceWorkflows.versionId, versionId),
                isNull(occurrenceWorkflows.closedAt),
              ),
            )
            .groupBy(
              workflowSteps.id,
              workflowSteps.key,
              workflowSteps.name,
              workflowSteps.stepType,
              workflowSteps.sortOrder,
              departments.name,
            )
            .orderBy(asc(workflowSteps.sortOrder), asc(workflowSteps.key));

          const steps = rows.map((row) => ({
            ...row,
            departmentName: row.departmentName ?? null,
            activeCount: Number(row.activeCount),
          }));
          const totalActive = steps.reduce((acc, s) => acc + s.activeCount, 0);

          return {
            versionId: ver.id,
            versionNumber: ver.versionNumber,
            totalActive,
            steps,
          };
        });
        return result;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          return reply.code(404).send({ code: ref.code });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/tenants/:id/workflows/:workflowId/migrate-instances',
    {
      preHandler,
      schema: {
        params: workflowParamsSchema,
        body: migrateInstancesBodySchema,
        response: {
          200: migrateInstancesResponseSchema,
          ...staffErrors,
          422: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, workflowId } = request.params;
      const { fromVersionId, toVersionId, stepMapping } = request.body;

      try {
        const result = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          if (fromVersionId === toVersionId) {
            throw new Refusal<WorkflowRefusal>({
              status: 422,
              code: 'invalid_migration_target',
            });
          }

          const versions = await tx
            .select()
            .from(workflowVersions)
            .where(
              and(
                eq(workflowVersions.tenantId, tenantId),
                eq(workflowVersions.workflowId, workflowId),
                inArray(workflowVersions.id, [fromVersionId, toVersionId]),
              ),
            );
          const fromVer = versions.find((v) => v.id === fromVersionId);
          const toVer = versions.find((v) => v.id === toVersionId);
          if (!fromVer || !toVer) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'version_not_found' });
          }
          if (toVer.status !== 'published') {
            throw new Refusal<WorkflowRefusal>({
              status: 422,
              code: 'invalid_migration_target',
            });
          }

          const toSteps = await tx
            .select()
            .from(workflowSteps)
            .where(
              and(eq(workflowSteps.tenantId, tenantId), eq(workflowSteps.versionId, toVersionId)),
            );
          const toStepById = new Map(toSteps.map((s) => [s.id, s]));

          const fromSteps = await tx
            .select()
            .from(workflowSteps)
            .where(
              and(eq(workflowSteps.tenantId, tenantId), eq(workflowSteps.versionId, fromVersionId)),
            );
          const fromStepById = new Map(fromSteps.map((s) => [s.id, s]));

          const activeInstances = await tx
            .select({
              id: occurrenceWorkflows.id,
              occurrenceId: occurrenceWorkflows.occurrenceId,
              currentStepId: occurrenceWorkflows.currentStepId,
              currentDepartmentId: occurrenceWorkflows.currentDepartmentId,
              occurrenceStatus: occurrences.status,
              categoryDepartmentId: categories.departmentId,
            })
            .from(occurrenceWorkflows)
            .innerJoin(occurrences, eq(occurrences.id, occurrenceWorkflows.occurrenceId))
            .innerJoin(categories, eq(categories.id, occurrences.categoryId))
            .where(
              and(
                eq(occurrenceWorkflows.tenantId, tenantId),
                eq(occurrenceWorkflows.versionId, fromVersionId),
                isNull(occurrenceWorkflows.closedAt),
              ),
            )
            .for('update', { of: occurrenceWorkflows });

          for (const inst of activeInstances) {
            const targetStepId = stepMapping[inst.currentStepId];
            if (!targetStepId) {
              throw new Refusal<WorkflowRefusal>({
                status: 422,
                code: 'incomplete_step_mapping',
              });
            }
            if (!toStepById.has(targetStepId)) {
              throw new Refusal<WorkflowRefusal>({
                status: 422,
                code: 'invalid_step_reference',
              });
            }
          }

          const now = new Date();
          for (const inst of activeInstances) {
            const targetStep = toStepById.get(stepMapping[inst.currentStepId]!)!;
            const fromStep = fromStepById.get(inst.currentStepId);
            const toDepartmentId = targetStep.useCategoryDepartment
              ? inst.categoryDepartmentId
              : targetStep.departmentId;
            const stepDueAt =
              targetStep.stepType === 'final' || targetStep.slaDays === null
                ? null
                : new Date(now.getTime() + targetStep.slaDays * DAY_MS);
            const closedAt = targetStep.stepType === 'final' ? now : null;

            if (targetStep.stepType !== 'field') {
              const activeWos = await tx
                .select({ id: workOrders.id, status: workOrders.status })
                .from(workOrders)
                .where(
                  and(
                    eq(workOrders.tenantId, tenantId),
                    eq(workOrders.occurrenceId, inst.occurrenceId),
                    inArray(workOrders.status, [...ACTIVE_WORK_ORDER_STATUSES]),
                  ),
                );
              if (activeWos.length > 0) {
                await tx
                  .update(workOrders)
                  .set({ status: 'cancelled', updatedAt: now })
                  .where(
                    inArray(
                      workOrders.id,
                      activeWos.map((w) => w.id),
                    ),
                  );
                await tx.insert(statusEvents).values(
                  activeWos.map((w) => ({
                    tenantId,
                    occurrenceId: inst.occurrenceId,
                    workOrderId: w.id,
                    fromStatus: w.status,
                    toStatus: 'cancelled',
                    actorUserId: staff.userId,
                  })),
                );
              }
            }

            await tx
              .update(occurrenceWorkflows)
              .set({
                versionId: toVersionId,
                currentStepId: targetStep.id,
                currentDepartmentId: toDepartmentId,
                stepDueAt,
                enteredAt: now,
                closedAt,
                updatedAt: now,
              })
              .where(eq(occurrenceWorkflows.id, inst.id));

            await tx.insert(occurrenceStepEvents).values({
              tenantId,
              instanceId: inst.id,
              occurrenceId: inst.occurrenceId,
              fromStepId: inst.currentStepId,
              toStepId: targetStep.id,
              fromDepartmentId: inst.currentDepartmentId,
              toDepartmentId,
              eventKind: 'version_migrate',
              actorUserId: staff.userId,
              visibleToCitizen: false,
              details: { fromVersionId, toVersionId },
            });

            if (fromStep && targetStep.publicStatus !== fromStep.publicStatus) {
              const nextOccStatus = PUBLIC_STATUS_TO_OCCURRENCE_STATUS[targetStep.publicStatus];
              if (nextOccStatus !== inst.occurrenceStatus) {
                await tx
                  .update(occurrences)
                  .set({ status: nextOccStatus, updatedAt: now })
                  .where(eq(occurrences.id, inst.occurrenceId));
                await tx.insert(statusEvents).values({
                  tenantId,
                  occurrenceId: inst.occurrenceId,
                  fromStatus: inst.occurrenceStatus,
                  toStatus: nextOccStatus,
                  actorUserId: staff.userId,
                });
              }

              const openRequests = await tx
                .select({ id: requests.id, status: requests.status })
                .from(requests)
                .where(
                  and(
                    eq(requests.tenantId, tenantId),
                    eq(requests.occurrenceId, inst.occurrenceId),
                    notInArray(requests.status, [...FINAL_REQUEST_STATUSES]),
                  ),
                );
              if (openRequests.length > 0) {
                await tx
                  .update(requests)
                  .set({
                    status: targetStep.publicStatus,
                    statusChangedAt: now,
                    updatedAt: now,
                  })
                  .where(
                    inArray(
                      requests.id,
                      openRequests.map((r) => r.id),
                    ),
                  );
                await tx.insert(statusEvents).values(
                  openRequests.map((r) => ({
                    tenantId,
                    occurrenceId: inst.occurrenceId,
                    requestId: r.id,
                    fromStatus: r.status,
                    toStatus: targetStep.publicStatus,
                    actorUserId: staff.userId,
                  })),
                );
              }
            }
          }

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.migrate_instances',
              targetType: 'workflow',
              targetId: workflowId,
            },
          );

          return { migratedCount: activeInstances.length };
        });
        return result;
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
          if (ref.status === 422) return reply.code(422).send({ code: ref.code });
        }
        throw error;
      }
    },
  );
}
