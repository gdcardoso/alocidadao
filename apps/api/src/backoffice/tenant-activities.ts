import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  activityZones,
  apiErrorSchema,
  tenantActivitiesResponseSchema,
  tenantActivityRefusalSchema,
  tenantActivityReleaseBodySchema,
  tenantActivitySchema,
  tenantActivityUpdateBodySchema,
  unknownLinkFields,
  type FormDefinition,
  type IconGroup,
  type StaffAuditAction,
  type TenantActivitiesResponse,
  type TenantActivity,
  type TenantActivityRefusal,
} from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Refusal } from '../panel/actions.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';
import { ensureTenant } from './workflows.js';

// Liberação das atividades do catálogo para a prefeitura (RF-22 a RF-26), na aba Atividades da
// prefeitura no backoffice. A liberação é a linha de `categories`: secretaria, prazo, workflow e
// links são da prefeitura; nome, ícone, cor e raio vêm da atividade (gatilho da 0072).

const { activities, categories, departments, workflows, workflowVersions } = schema;

type Staff = { userId: string; platformRole: 'admin' | 'support' };
type ReleaseRefusal = TenantActivityRefusal & { status: 404 | 409 | 422 };

function refuse(refusal: ReleaseRefusal): never {
  throw new Refusal<ReleaseRefusal>(refusal);
}

const tenantParamsSchema = z.object({ id: z.uuid() });
const releaseParamsSchema = z.object({ id: z.uuid(), categoryId: z.uuid() });

const errors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: tenantActivityRefusalSchema,
  409: tenantActivityRefusalSchema,
  422: tenantActivityRefusalSchema,
} as const;

type ReleaseRow = {
  category_id: string;
  activity_id: string;
  name: string;
  icon: string;
  icon_group: IconGroup;
  zone_urban: boolean;
  zone_rural: boolean;
  group_name: string | null;
  mode: TenantActivity['mode'];
  department_id: string;
  department_name: string;
  deadline_days: number;
  workflow_id: string | null;
  workflow_name: string | null;
  link_urls: Record<string, string>;
  active: boolean;
  activity_active: boolean;
  definition: FormDefinition;
  open_request_count: number;
};

/** Liberações da prefeitura, ligadas primeiro. */
async function queryReleases(
  tx: Transaction,
  tenantId: string,
  categoryId?: string,
): Promise<TenantActivity[]> {
  const result = await tx.execute<ReleaseRow>(sql`
    SELECT c.id AS category_id, c.activity_id, c.name, c.icon, c.icon_group,
      a.zone_urban, a.zone_rural, g.name AS group_name, a.mode,
      c.department_id, d.name AS department_name, c.default_deadline_days AS deadline_days,
      c.workflow_id, w.name AS workflow_name, c.link_urls, c.active, a.active AS activity_active,
      coalesce(f.definition, (SELECT df.definition FROM forms df WHERE df.is_default)) AS definition,
      (SELECT count(*)::int FROM requests r
        WHERE r.tenant_id = c.tenant_id AND r.category_id = c.id
          AND r.status NOT IN ('completed', 'rejected', 'cancelled')) AS open_request_count
    FROM categories c
    JOIN activities a ON a.id = c.activity_id
    LEFT JOIN activity_groups g ON g.id = a.group_id
    LEFT JOIN forms f ON f.id = a.form_id
    JOIN departments d ON d.tenant_id = c.tenant_id AND d.id = c.department_id
    LEFT JOIN workflows w ON w.tenant_id = c.tenant_id AND w.id = c.workflow_id
    WHERE c.tenant_id = ${tenantId}
      AND ${categoryId ? sql`c.id = ${categoryId}` : sql`true`}
    ORDER BY c.active DESC, a.name_key
  `);
  return result.rows.map((row) => {
    const links = row.definition.fields.flatMap((field) =>
      field.type === 'link'
        ? [{ fieldId: field.id, label: field.label, url: row.link_urls[field.id] ?? null }]
        : [],
    );
    return {
      categoryId: row.category_id,
      activityId: row.activity_id,
      name: row.name,
      icon: row.icon,
      iconGroup: row.icon_group,
      zones: activityZones({ zoneUrban: row.zone_urban, zoneRural: row.zone_rural }),
      groupName: row.group_name,
      mode: row.mode,
      departmentId: row.department_id,
      departmentName: row.department_name,
      deadlineDays: row.deadline_days,
      workflowId: row.workflow_id,
      workflowName: row.workflow_name,
      links,
      missingLinks: links.filter((link) => !link.url).map((link) => link.fieldId),
      active: row.active,
      activityActive: row.activity_active,
      openRequestCount: Number(row.open_request_count),
    };
  });
}

/** Secretarias ligadas na prefeitura (a central fica de fora): as opções da liberação. */
async function linkedDepartments(tx: Transaction, tenantId: string) {
  return tx
    .select({ id: departments.id, name: departments.name })
    .from(departments)
    .where(
      and(
        eq(departments.tenantId, tenantId),
        eq(departments.active, true),
        eq(departments.kind, 'regular'),
      ),
    )
    .orderBy(departments.name);
}

async function loadTenantActivities(
  tx: Transaction,
  tenantId: string,
): Promise<TenantActivitiesResponse> {
  const items = await queryReleases(tx, tenantId);
  const departmentRows = await linkedDepartments(tx, tenantId);
  const released = new Set(items.filter((item) => item.active).map((item) => item.activityId));
  const catalog = await tx.execute<{
    id: string;
    name: string;
    icon: string;
    icon_group: IconGroup;
    zone_urban: boolean;
    zone_rural: boolean;
    group_id: string | null;
    group_name: string | null;
    mode: TenantActivity['mode'];
  }>(sql`
    SELECT a.id, a.name, a.icon, a.icon_group, a.zone_urban, a.zone_rural, a.group_id,
      g.name AS group_name, a.mode
    FROM activities a LEFT JOIN activity_groups g ON g.id = a.group_id
    WHERE a.active
    ORDER BY a.name_key
  `);
  const blockedReason = departmentRows.length === 0 ? ('department_missing' as const) : null;
  const available = catalog.rows
    .filter((row) => !released.has(row.id))
    .map((row) => ({
      activityId: row.id,
      name: row.name,
      icon: row.icon,
      iconGroup: row.icon_group,
      zones: activityZones({ zoneUrban: row.zone_urban, zoneRural: row.zone_rural }),
      groupId: row.group_id,
      groupName: row.group_name,
      mode: row.mode,
      blockedReason,
    }));
  const published = await tx.execute<{ id: string; name: string; is_default: boolean }>(sql`
    SELECT w.id, w.name, w.is_default FROM workflows w
    WHERE w.tenant_id = ${tenantId} AND EXISTS (
      SELECT 1 FROM workflow_versions v
      WHERE v.tenant_id = w.tenant_id AND v.workflow_id = w.id AND v.status = 'published'
    )
    ORDER BY w.is_default DESC, w.name
  `);
  return {
    items,
    available,
    departments: departmentRows,
    workflows: published.rows.map((row) => ({
      id: row.id,
      name: row.name,
      isDefault: row.is_default,
    })),
  };
}

async function checkDepartment(tx: Transaction, tenantId: string, departmentId: string) {
  const options = await linkedDepartments(tx, tenantId);
  if (options.length === 0) refuse({ status: 422, code: 'department_missing' });
  if (!options.some((option) => option.id === departmentId)) {
    refuse({ status: 422, code: 'department_unavailable' });
  }
}

/** O workflow é da prefeitura e tem versão publicada (como na rota antiga da categoria). */
async function checkWorkflow(tx: Transaction, tenantId: string, workflowId: string | null) {
  if (workflowId === null) return;
  const [wf] = await tx
    .select({ id: workflows.id })
    .from(workflows)
    .where(and(eq(workflows.tenantId, tenantId), eq(workflows.id, workflowId)))
    .limit(1);
  if (!wf) refuse({ status: 404, code: 'workflow_not_found' });
  const [published] = await tx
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
  if (!published) refuse({ status: 422, code: 'workflow_not_published' });
}

async function audit(
  tx: Transaction,
  staff: Staff,
  tenantId: string,
  action: StaffAuditAction,
  categoryId: string,
) {
  await insertStaffAudit(
    tx,
    { ...staff, tenantId },
    { action, targetType: 'category', targetId: categoryId },
  );
}

export function registerTenantActivityRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  const run = async <T>(
    staff: Staff,
    tenantId: string,
    fn: (tx: Transaction) => Promise<T>,
  ): Promise<{ ok: T } | { refusal: ReleaseRefusal }> => {
    try {
      return {
        ok: await withContext(db, { ...staff, tenantId }, async (tx) => {
          try {
            await ensureTenant(tx, tenantId);
          } catch (error) {
            if (error instanceof Refusal) refuse({ status: 404, code: 'tenant_not_found' });
            throw error;
          }
          return fn(tx);
        }),
      };
    } catch (error) {
      if (error instanceof Refusal) {
        return { refusal: (error as Refusal<ReleaseRefusal>).refusal };
      }
      throw error;
    }
  };

  app.get(
    '/backoffice/tenants/:id/activities',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        response: { 200: tenantActivitiesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const tenantId = request.params.id;
      const result = await run(staff, tenantId, (tx) => loadTenantActivities(tx, tenantId));
      if ('refusal' in result) {
        const { status, ...payload } = result.refusal;
        return reply.code(status).send(payload);
      }
      return result.ok;
    },
  );

  app.post(
    '/backoffice/tenants/:id/activities',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        body: tenantActivityReleaseBodySchema,
        response: { 201: tenantActivitiesResponseSchema, ...errors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const tenantId = request.params.id;
      const result = await run(staff, tenantId, async (tx) => {
        for (const item of request.body.items) {
          const { activityId } = item;
          const [activity] = await tx
            .select({ active: activities.active })
            .from(activities)
            .where(eq(activities.id, activityId))
            .limit(1);
          if (!activity?.active) refuse({ status: 422, code: 'activity_unavailable', activityId });
          try {
            await checkDepartment(tx, tenantId, item.departmentId);
            await checkWorkflow(tx, tenantId, item.workflowId);
          } catch (error) {
            if (error instanceof Refusal) {
              refuse({ ...(error as Refusal<ReleaseRefusal>).refusal, activityId });
            }
            throw error;
          }

          const [existing] = await tx
            .select({ id: categories.id, active: categories.active })
            .from(categories)
            .where(and(eq(categories.tenantId, tenantId), eq(categories.activityId, activityId)))
            .for('update')
            .limit(1);
          if (existing?.active) {
            refuse({ status: 409, code: 'activity_already_released', activityId });
          }
          let categoryId: string;
          if (existing) {
            // Retirada antes: religa a mesma liberação, sem duplicar (as solicitações antigas ficam).
            await tx
              .update(categories)
              .set({
                departmentId: item.departmentId,
                defaultDeadlineDays: item.deadlineDays,
                workflowId: item.workflowId,
                active: true,
              })
              .where(and(eq(categories.tenantId, tenantId), eq(categories.id, existing.id)));
            categoryId = existing.id;
          } else {
            const [row] = await tx
              .insert(categories)
              .values({
                tenantId,
                activityId,
                departmentId: item.departmentId,
                defaultDeadlineDays: item.deadlineDays,
                workflowId: item.workflowId,
                // Nome, ícone, cor e raio vêm da atividade (gatilho categories_activity_sync).
                name: '',
              })
              .returning({ id: categories.id });
            categoryId = row!.id;
          }
          await audit(tx, staff, tenantId, 'tenant_activity.release', categoryId);
        }
        return loadTenantActivities(tx, tenantId);
      });
      if ('refusal' in result) {
        const { status, ...payload } = result.refusal;
        return reply.code(status).send(payload);
      }
      return reply.code(201).send(result.ok);
    },
  );

  app.patch(
    '/backoffice/tenants/:id/activities/:categoryId',
    {
      preHandler,
      schema: {
        params: releaseParamsSchema,
        body: tenantActivityUpdateBodySchema,
        response: { 200: tenantActivitySchema, ...errors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, categoryId } = request.params;
      const body = request.body;
      const result = await run(staff, tenantId, async (tx) => {
        const [current] = await tx
          .select({
            active: categories.active,
            activityId: categories.activityId,
            departmentId: categories.departmentId,
            deadlineDays: categories.defaultDeadlineDays,
            workflowId: categories.workflowId,
            linkUrls: categories.linkUrls,
          })
          .from(categories)
          .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)))
          .for('update')
          .limit(1);
        if (!current) refuse({ status: 404, code: 'category_not_found' });

        if (body.departmentId !== undefined && body.departmentId !== current.departmentId) {
          await checkDepartment(tx, tenantId, body.departmentId);
        }
        if (body.workflowId !== undefined && body.workflowId !== current.workflowId) {
          await checkWorkflow(tx, tenantId, body.workflowId);
        }
        if (body.active === true && !current.active) {
          const [activity] = await tx
            .select({ active: activities.active })
            .from(activities)
            .where(eq(activities.id, current.activityId))
            .limit(1);
          // Excluída do catálogo: restaurar a atividade antes (RF-28).
          if (!activity?.active) refuse({ status: 409, code: 'activity_inactive' });
          // Religar com uma secretaria que foi desligada depois.
          await checkDepartment(tx, tenantId, body.departmentId ?? current.departmentId);
        }
        if (body.linkUrls !== undefined) {
          const [release] = await queryReleases(tx, tenantId, categoryId);
          const known = release!.links.map((link) => link.fieldId);
          const unknown = unknownLinkFields(body.linkUrls, known);
          if (unknown.length > 0) {
            refuse({ status: 422, code: 'link_field_invalid', fieldIds: unknown });
          }
        }

        await tx
          .update(categories)
          .set({
            ...(body.departmentId !== undefined ? { departmentId: body.departmentId } : {}),
            ...(body.deadlineDays !== undefined ? { defaultDeadlineDays: body.deadlineDays } : {}),
            ...(body.workflowId !== undefined ? { workflowId: body.workflowId } : {}),
            ...(body.linkUrls !== undefined ? { linkUrls: body.linkUrls } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          })
          .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)));

        const changed =
          (body.departmentId !== undefined && body.departmentId !== current.departmentId) ||
          (body.deadlineDays !== undefined && body.deadlineDays !== current.deadlineDays) ||
          (body.workflowId !== undefined && body.workflowId !== current.workflowId) ||
          (body.linkUrls !== undefined &&
            JSON.stringify(body.linkUrls) !== JSON.stringify(current.linkUrls));
        if (body.active === false && current.active) {
          await audit(tx, staff, tenantId, 'tenant_activity.withdraw', categoryId);
        }
        if (body.active === true && !current.active) {
          await audit(tx, staff, tenantId, 'tenant_activity.release', categoryId);
        }
        if (changed) await audit(tx, staff, tenantId, 'tenant_activity.update', categoryId);
        return (await queryReleases(tx, tenantId, categoryId))[0]!;
      });
      if ('refusal' in result) {
        const { status, ...payload } = result.refusal;
        return reply.code(status).send(payload);
      }
      return result.ok;
    },
  );
}
