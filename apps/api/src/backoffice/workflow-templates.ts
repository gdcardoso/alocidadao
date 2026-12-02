import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  apiErrorSchema,
  applyTemplateBodySchema,
  templateStationRoles,
  validateWorkflowDefinition,
  validateWorkflowTemplateDefinition,
  workflowDetailSchema,
  workflowTemplateCreateBodySchema,
  workflowTemplateDefinitionSchema,
  workflowTemplateDetailSchema,
  workflowTemplateUpdateBodySchema,
  workflowTemplateVersionCreateBodySchema,
  workflowTemplatesResponseSchema,
  workflowValidationIssueSchema,
  type WorkflowDefinitionInput,
  type WorkflowTemplateDefinition,
  type WorkflowTemplateDetail,
  type WorkflowTemplateSummary,
  type WorkflowValidationIssue,
} from '@alocidadao/shared';
import { and, asc, desc, eq, inArray } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  WORKFLOW_NAME_CONSTRAINT,
  WORKFLOW_TEMPLATE_NAME_CONSTRAINT,
  isUniqueViolation,
  violatedConstraint,
} from '../db-errors.js';
import { Refusal } from '../panel/actions.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';
import {
  ensureTenant,
  loadTenantStationsForValidation,
  loadWorkflowDetail,
  replaceVersionGraph,
} from './workflows.js';

const {
  departments,
  users,
  workflowTemplateVersions,
  workflowTemplates,
  workflowVersions,
  workflows,
} = schema;

const templateParamsSchema = z.object({ templateId: z.uuid() });
const tenantParamsSchema = z.object({ id: z.uuid() });

const staffErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
} as const;

const validationErrorSchema = apiErrorSchema.extend({
  issues: z.array(workflowValidationIssueSchema).optional(),
});

type TemplateRefusal =
  | {
      status: 404;
      code: 'tenant_not_found' | 'template_not_found' | 'template_version_not_found';
    }
  | { status: 409; code: 'workflow_name_taken' | 'template_name_taken' }
  | {
      status: 422;
      code: 'workflow_invalid' | 'incomplete_role_mapping' | 'station_unavailable';
      issues?: WorkflowValidationIssue[];
    };

const STARTER_TEMPLATE_DEFINITION: WorkflowTemplateDefinition = {
  steps: [
    {
      key: 'triagem',
      name: 'Triagem inicial',
      stepType: 'review',
      stationRole: 'Central',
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
      stationRole: null,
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
};

async function loadTemplateDetail(
  tx: Transaction,
  templateId: string,
): Promise<WorkflowTemplateDetail | undefined> {
  const [tpl] = await tx
    .select()
    .from(workflowTemplates)
    .where(eq(workflowTemplates.id, templateId))
    .limit(1);
  if (!tpl) return undefined;

  const versions = await tx
    .select({
      id: workflowTemplateVersions.id,
      versionNumber: workflowTemplateVersions.versionNumber,
      definition: workflowTemplateVersions.definition,
      publishedAt: workflowTemplateVersions.publishedAt,
      publishedByName: users.name,
    })
    .from(workflowTemplateVersions)
    .leftJoin(users, eq(users.id, workflowTemplateVersions.publishedBy))
    .where(eq(workflowTemplateVersions.templateId, templateId))
    .orderBy(desc(workflowTemplateVersions.versionNumber));

  return {
    id: tpl.id,
    name: tpl.name,
    description: tpl.description,
    suggestedCategory: tpl.suggestedCategory,
    versions: versions.map((v) => ({
      id: v.id,
      versionNumber: v.versionNumber,
      definition: workflowTemplateDefinitionSchema.parse(v.definition),
      publishedAt: v.publishedAt.toISOString(),
      publishedByName: v.publishedByName ?? null,
    })),
  };
}

/** Catálogo global de templates de workflow e instanciação em prefeituras (Fase 4). */
export function registerBackofficeWorkflowTemplateRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/backoffice/workflow-templates',
    {
      preHandler,
      schema: { response: { 200: workflowTemplatesResponseSchema, ...staffErrors } },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;

      const items = await withContext(db, staff, async (tx): Promise<WorkflowTemplateSummary[]> => {
        const templates = await tx
          .select()
          .from(workflowTemplates)
          .orderBy(asc(workflowTemplates.name));
        if (templates.length === 0) return [];

        const templateIds = templates.map((t) => t.id);
        const versions = await tx
          .select()
          .from(workflowTemplateVersions)
          .where(inArray(workflowTemplateVersions.templateId, templateIds))
          .orderBy(desc(workflowTemplateVersions.versionNumber));

        return templates.map((tpl) => {
          const latest = versions.find((v) => v.templateId === tpl.id);
          const def = latest ? workflowTemplateDefinitionSchema.parse(latest.definition) : null;
          return {
            id: tpl.id,
            name: tpl.name,
            description: tpl.description,
            suggestedCategory: tpl.suggestedCategory,
            latestVersionNumber: latest?.versionNumber ?? null,
            latestVersionId: latest?.id ?? null,
            stationRoles: def ? templateStationRoles(def) : [],
            updatedAt: tpl.updatedAt.toISOString(),
          };
        });
      });

      return { items };
    },
  );

  app.post(
    '/backoffice/workflow-templates',
    {
      preHandler,
      schema: {
        body: workflowTemplateCreateBodySchema,
        response: {
          201: workflowTemplateDetailSchema,
          ...staffErrors,
          409: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const body = request.body;

      try {
        const created = await withContext(db, staff, async (tx) => {
          const [tpl] = await tx
            .insert(workflowTemplates)
            .values({
              name: body.name,
              description: body.description,
              suggestedCategory: body.suggestedCategory,
            })
            .returning();

          await tx.insert(workflowTemplateVersions).values({
            templateId: tpl!.id,
            versionNumber: 1,
            definition: STARTER_TEMPLATE_DEFINITION,
            publishedBy: staff.userId,
          });

          await insertStaffAudit(
            tx,
            { ...staff, tenantId: null },
            {
              action: 'workflow_template.create',
              targetType: 'workflow_template',
              targetId: tpl!.id,
            },
          );

          return (await loadTemplateDetail(tx, tpl!.id))!;
        });
        return reply.code(201).send(created);
      } catch (error) {
        if (
          isUniqueViolation(error) &&
          violatedConstraint(error) === WORKFLOW_TEMPLATE_NAME_CONSTRAINT
        ) {
          return reply.code(409).send({ code: 'template_name_taken' });
        }
        throw error;
      }
    },
  );

  app.get(
    '/backoffice/workflow-templates/:templateId',
    {
      preHandler,
      schema: {
        params: templateParamsSchema,
        response: { 200: workflowTemplateDetailSchema, ...staffErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const detail = await withContext(db, staff, (tx) =>
        loadTemplateDetail(tx, request.params.templateId),
      );
      if (!detail) return reply.code(404).send({ code: 'template_not_found' });
      return detail;
    },
  );

  app.patch(
    '/backoffice/workflow-templates/:templateId',
    {
      preHandler,
      schema: {
        params: templateParamsSchema,
        body: workflowTemplateUpdateBodySchema,
        response: {
          200: workflowTemplateDetailSchema,
          ...staffErrors,
          409: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { templateId } = request.params;
      const body = request.body;

      try {
        const updated = await withContext(db, staff, async (tx) => {
          const [existing] = await tx
            .select({ id: workflowTemplates.id })
            .from(workflowTemplates)
            .where(eq(workflowTemplates.id, templateId))
            .limit(1);
          if (!existing) {
            throw new Refusal<TemplateRefusal>({ status: 404, code: 'template_not_found' });
          }

          await tx
            .update(workflowTemplates)
            .set({
              ...(body.name !== undefined ? { name: body.name } : {}),
              ...(body.description !== undefined ? { description: body.description } : {}),
              ...(body.suggestedCategory !== undefined
                ? { suggestedCategory: body.suggestedCategory }
                : {}),
              updatedAt: new Date(),
            })
            .where(eq(workflowTemplates.id, templateId));

          await insertStaffAudit(
            tx,
            { ...staff, tenantId: null },
            {
              action: 'workflow_template.update',
              targetType: 'workflow_template',
              targetId: templateId,
            },
          );

          return (await loadTemplateDetail(tx, templateId))!;
        });
        return updated;
      } catch (error) {
        if (error instanceof Refusal) {
          return reply.code(404).send({ code: 'template_not_found' });
        }
        if (
          isUniqueViolation(error) &&
          violatedConstraint(error) === WORKFLOW_TEMPLATE_NAME_CONSTRAINT
        ) {
          return reply.code(409).send({ code: 'template_name_taken' });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/workflow-templates/:templateId/versions',
    {
      preHandler,
      schema: {
        params: templateParamsSchema,
        body: workflowTemplateVersionCreateBodySchema,
        response: {
          201: workflowTemplateDetailSchema,
          ...staffErrors,
          422: validationErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { templateId } = request.params;
      const definition = request.body;

      const validation = validateWorkflowTemplateDefinition(definition);
      if (!validation.valid) {
        return reply.code(422).send({ code: 'workflow_invalid', issues: validation.issues });
      }

      try {
        const updated = await withContext(db, staff, async (tx) => {
          const [tpl] = await tx
            .select({ id: workflowTemplates.id })
            .from(workflowTemplates)
            .where(eq(workflowTemplates.id, templateId))
            .for('update')
            .limit(1);
          if (!tpl) {
            throw new Refusal<TemplateRefusal>({ status: 404, code: 'template_not_found' });
          }

          const [latest] = await tx
            .select({ versionNumber: workflowTemplateVersions.versionNumber })
            .from(workflowTemplateVersions)
            .where(eq(workflowTemplateVersions.templateId, templateId))
            .orderBy(desc(workflowTemplateVersions.versionNumber))
            .limit(1);

          await tx.insert(workflowTemplateVersions).values({
            templateId,
            versionNumber: (latest?.versionNumber ?? 0) + 1,
            definition,
            publishedBy: staff.userId,
          });

          await tx
            .update(workflowTemplates)
            .set({ updatedAt: new Date() })
            .where(eq(workflowTemplates.id, templateId));

          await insertStaffAudit(
            tx,
            { ...staff, tenantId: null },
            {
              action: 'workflow_template.version_publish',
              targetType: 'workflow_template',
              targetId: templateId,
            },
          );

          return (await loadTemplateDetail(tx, templateId))!;
        });
        return reply.code(201).send(updated);
      } catch (error) {
        if (error instanceof Refusal) {
          return reply.code(404).send({ code: 'template_not_found' });
        }
        throw error;
      }
    },
  );

  app.post(
    '/backoffice/tenants/:id/workflows/from-template',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        body: applyTemplateBodySchema,
        response: {
          201: workflowDetailSchema,
          ...staffErrors,
          409: apiErrorSchema,
          422: validationErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const tenantId = request.params.id;
      const body = request.body;

      try {
        const created = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);

          const [tplVersion] = await tx
            .select()
            .from(workflowTemplateVersions)
            .where(eq(workflowTemplateVersions.id, body.templateVersionId))
            .limit(1);
          if (!tplVersion) {
            throw new Refusal<TemplateRefusal>({
              status: 404,
              code: 'template_version_not_found',
            });
          }

          const templateDef = workflowTemplateDefinitionSchema.parse(tplVersion.definition);
          const roles = templateStationRoles(templateDef);
          const mappedDeptIds = new Set<string>();
          for (const role of roles) {
            const deptId = body.roleMapping[role];
            if (!deptId) {
              throw new Refusal<TemplateRefusal>({
                status: 422,
                code: 'incomplete_role_mapping',
              });
            }
            mappedDeptIds.add(deptId);
          }

          if (mappedDeptIds.size > 0) {
            const activeDepts = await tx
              .select({ id: departments.id, active: departments.active })
              .from(departments)
              .where(
                and(
                  eq(departments.tenantId, tenantId),
                  inArray(departments.id, [...mappedDeptIds]),
                ),
              );
            const activeSet = new Set(activeDepts.filter((d) => d.active).map((d) => d.id));
            for (const deptId of mappedDeptIds) {
              if (!activeSet.has(deptId)) {
                throw new Refusal<TemplateRefusal>({
                  status: 422,
                  code: 'station_unavailable',
                });
              }
            }
          }

          const concreteDefinition: WorkflowDefinitionInput = {
            steps: templateDef.steps.map((step, index) => ({
              key: step.key,
              name: step.name,
              stepType: step.stepType,
              departmentId: step.stationRole ? (body.roleMapping[step.stationRole] ?? null) : null,
              useCategoryDepartment: false,
              publicStatus: step.publicStatus,
              slaDays: step.slaDays,
              isInitial: step.isInitial,
              visibleToCitizen: step.visibleToCitizen,
              position: step.position,
              sortOrder: step.sortOrder ?? index,
            })),
            transitions: templateDef.transitions,
          };

          if (body.publishImmediately) {
            const stationInfo = await loadTenantStationsForValidation(tx, tenantId);
            const validation = validateWorkflowDefinition(concreteDefinition, {
              departments: stationInfo,
              isDefaultWorkflow: false,
            });
            if (!validation.valid) {
              throw new Refusal<TemplateRefusal>({
                status: 422,
                code: 'workflow_invalid',
                issues: validation.issues,
              });
            }
          }

          const [wf] = await tx
            .insert(workflows)
            .values({
              tenantId,
              name: body.name,
              description: body.description,
              isDefault: false,
              sourceTemplateVersionId: tplVersion.id,
            })
            .returning();

          const [version] = await tx
            .insert(workflowVersions)
            .values({
              tenantId,
              workflowId: wf!.id,
              versionNumber: 1,
              status: 'draft',
            })
            .returning();

          await replaceVersionGraph(tx, tenantId, version!.id, concreteDefinition);

          if (body.publishImmediately) {
            await tx
              .update(workflowVersions)
              .set({
                status: 'published',
                publishedAt: new Date(),
                publishedBy: staff.userId,
              })
              .where(
                and(eq(workflowVersions.tenantId, tenantId), eq(workflowVersions.id, version!.id)),
              );
          }

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'workflow.apply_template',
              targetType: 'workflow',
              targetId: wf!.id,
            },
          );

          return (await loadWorkflowDetail(tx, tenantId, wf!.id))!;
        });
        return reply.code(201).send(created);
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as TemplateRefusal;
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
}
