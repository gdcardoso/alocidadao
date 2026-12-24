import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  apiErrorSchema,
  stationCreateBodySchema,
  stationRefusalSchema,
  stationRowSchema,
  stationUpdateBodySchema,
  stationsResponseSchema,
  type StaffAuditAction,
  type StationInUse,
  type StationRow,
} from '@alocidadao/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  DEPARTMENT_CATALOG_NAME_CONSTRAINT,
  DEPARTMENT_NAME_CONSTRAINT,
  DEPARTMENT_TENANT_CATALOG_CONSTRAINT,
  isPgError,
  isUniqueViolation,
  violatedConstraint,
} from '../db-errors.js';
import { Refusal } from '../panel/actions.js';
import { insertStaffAudit } from '../panel/audit.js';
import { entryWithName, isReservedDepartmentName } from './department-catalog.js';
import { requirePlatformStaff } from './staff.js';

const { departments, departmentCatalog, tenants } = schema;

const tenantParamsSchema = z.object({ id: z.uuid() });
const stationParamsSchema = z.object({ id: z.uuid(), stationId: z.uuid() });

const staffErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
  404: apiErrorSchema,
} as const;

type StationRefusal =
  | { status: 404; code: 'tenant_not_found' | 'station_not_found' }
  | { status: 409; code: 'station_in_use'; inUse: StationInUse }
  | { status: 409; code: 'catalog_name_taken'; catalogId: string; catalogActive: boolean }
  | {
      status: 409;
      code:
        | 'department_name_taken'
        | 'cannot_deactivate_central'
        | 'name_from_catalog'
        | 'catalog_entry_inactive'
        | 'catalog_entry_not_found'
        | 'already_linked'
        | 'reserved_name';
    };

async function ensureTenant(tx: Transaction, tenantId: string): Promise<void> {
  const [tenant] = await tx
    .select({ id: tenants.id })
    .from(tenants)
    .where(eq(tenants.id, tenantId))
    .limit(1);
  if (!tenant) throw new Refusal<StationRefusal>({ status: 404, code: 'tenant_not_found' });
}

type StationQueryRow = {
  id: string;
  name: string;
  kind: StationRow['kind'];
  active: boolean;
  description: string | null;
  catalog_id: string | null;
  category_count: number;
  active_category_count: number;
  team_count: number;
  manager_count: number;
  published_workflow_count: number;
};

async function queryStations(
  tx: Transaction,
  tenantId: string,
  stationIds?: string[],
): Promise<StationRow[]> {
  const result = await tx.execute<StationQueryRow>(sql`
    SELECT d.id, d.name, d.kind, d.active, d.description, d.catalog_id,
      (SELECT count(*)::int FROM categories c
        WHERE c.tenant_id = d.tenant_id AND c.department_id = d.id) AS category_count,
      (SELECT count(*)::int FROM categories c
        WHERE c.tenant_id = d.tenant_id AND c.department_id = d.id AND c.active)
        AS active_category_count,
      (SELECT count(*)::int FROM teams t
        WHERE t.tenant_id = d.tenant_id AND t.department_id = d.id AND t.active) AS team_count,
      (SELECT count(*)::int FROM department_managers dm
        JOIN memberships m ON m.tenant_id = dm.tenant_id AND m.user_id = dm.user_id
        WHERE dm.tenant_id = d.tenant_id
          AND dm.department_id = d.id
          AND m.role = 'manager'
          AND m.status != 'inactive') AS manager_count,
      (SELECT count(distinct wv.workflow_id)::int
        FROM workflow_steps ws
        JOIN workflow_versions wv ON wv.id = ws.version_id
        WHERE ws.tenant_id = d.tenant_id
          AND ws.department_id = d.id
          AND wv.status = 'published') AS published_workflow_count
    FROM departments d
    WHERE d.tenant_id = ${tenantId}
      AND ${stationIds ? sql`d.id IN ${stationIds}` : sql`true`}
    ORDER BY (d.kind = 'central') DESC, d.active DESC, d.name ASC, d.id ASC
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    active: row.active,
    description: row.description,
    catalogId: row.catalog_id,
    categoryCount: Number(row.category_count),
    activeCategoryCount: Number(row.active_category_count),
    teamCount: Number(row.team_count),
    managerCount: Number(row.manager_count),
    publishedWorkflowCount: Number(row.published_workflow_count),
  }));
}

/**
 * O que impede desligar a secretaria na prefeitura: categorias ativas, equipes ativas (a
 * desativada não conta; #23), gestores com vínculo não inativo e workflows publicados.
 */
async function queryInUse(tx: Transaction, tenantId: string, stationId: string) {
  const result = await tx.execute<{
    categories: number;
    teams: number;
    managers: number;
    published_workflows: number;
  }>(sql`
    SELECT
      (SELECT count(*)::int FROM categories c
        WHERE c.tenant_id = ${tenantId} AND c.department_id = ${stationId} AND c.active)
        AS categories,
      -- Só as ativas: a desativada não recebe atividade e não prende a secretaria (#23).
      (SELECT count(*)::int FROM teams t
        WHERE t.tenant_id = ${tenantId} AND t.department_id = ${stationId} AND t.active) AS teams,
      (SELECT count(*)::int FROM department_managers dm
        JOIN memberships m ON m.tenant_id = dm.tenant_id AND m.user_id = dm.user_id
        WHERE dm.tenant_id = ${tenantId} AND dm.department_id = ${stationId}
          AND m.role = 'manager' AND m.status != 'inactive') AS managers,
      (SELECT count(distinct wv.workflow_id)::int
        FROM workflow_steps ws
        JOIN workflow_versions wv ON wv.id = ws.version_id
        WHERE ws.tenant_id = ${tenantId} AND ws.department_id = ${stationId}
          AND wv.status = 'published') AS published_workflows
  `);
  const row = result.rows[0]!;
  const inUse: StationInUse = {
    categories: Number(row.categories),
    teams: Number(row.teams),
    managers: Number(row.managers),
    publishedWorkflows: Number(row.published_workflows),
  };
  return Object.values(inUse).some((count) => count > 0) ? inUse : null;
}

/** Erros do banco das secretarias que viram recusa da API. */
async function translateStationError(
  db: Database,
  staff: { userId: string; platformRole: 'admin' | 'support' },
  error: unknown,
  name?: string,
): Promise<StationRefusal | undefined> {
  if (error instanceof Refusal) return error.refusal as StationRefusal;
  if (isPgError(error, '23514', 'catalog_entry_inactive')) {
    return { status: 409, code: 'catalog_entry_inactive' };
  }
  if (isPgError(error, '23503', 'catalog_entry_not_found')) {
    return { status: 409, code: 'catalog_entry_not_found' };
  }
  if (!isUniqueViolation(error)) return undefined;
  switch (violatedConstraint(error)) {
    case DEPARTMENT_CATALOG_NAME_CONSTRAINT: {
      const entry = name
        ? await withContext(db, staff, (tx) => entryWithName(tx, name))
        : undefined;
      return entry
        ? {
            status: 409,
            code: 'catalog_name_taken',
            catalogId: entry.id,
            catalogActive: entry.active,
          }
        : undefined;
    }
    case DEPARTMENT_NAME_CONSTRAINT:
      return { status: 409, code: 'department_name_taken' };
    case DEPARTMENT_TENANT_CATALOG_CONSTRAINT:
      return { status: 409, code: 'already_linked' };
    default:
      return undefined;
  }
}

/** Rotas das secretarias (departments) da prefeitura no Backoffice: ligar, desligar e editar. */
export function registerBackofficeStationRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/backoffice/tenants/:id/stations',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        response: { 200: stationsResponseSchema, ...staffErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const tenantId = request.params.id;
      try {
        const items = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          return queryStations(tx, tenantId);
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
    '/backoffice/tenants/:id/stations',
    {
      preHandler,
      schema: {
        params: tenantParamsSchema,
        body: stationCreateBodySchema,
        response: {
          201: stationsResponseSchema,
          ...staffErrors,
          409: stationRefusalSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const tenantId = request.params.id;
      const body = request.body;
      if ('name' in body && isReservedDepartmentName(body.name)) {
        return reply.code(409).send({ code: 'reserved_name' });
      }

      try {
        const items = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const audit = { ...staff, tenantId };
          const linked: string[] = [];

          if ('catalogIds' in body) {
            const ids = [...new Set(body.catalogIds)];
            const existing = await tx
              .select({
                id: departments.id,
                catalogId: departments.catalogId,
                active: departments.active,
              })
              .from(departments)
              .where(and(eq(departments.tenantId, tenantId), inArray(departments.catalogId, ids)));
            const byCatalog = new Map(existing.map((row) => [row.catalogId, row]));
            for (const catalogId of ids) {
              const current = byCatalog.get(catalogId);
              if (current?.active) continue; // já ligada: nada a fazer
              if (current) {
                // Desligada: volta com o que já tinha.
                await tx
                  .update(departments)
                  .set({ active: true })
                  .where(and(eq(departments.tenantId, tenantId), eq(departments.id, current.id)));
                linked.push(current.id);
              } else {
                // O nome vem do catálogo (gatilho); o valor aqui só satisfaz o NOT NULL.
                const [inserted] = await tx
                  .insert(departments)
                  .values({ tenantId, catalogId, name: catalogId, active: true })
                  .returning({ id: departments.id });
                linked.push(inserted!.id);
              }
            }
          } else {
            // Secretaria nova: entra no catálogo geral e já fica ligada nesta prefeitura.
            const [entry] = await tx
              .insert(departmentCatalog)
              .values({ name: body.name, description: body.description, origin: 'created' })
              .returning({ id: departmentCatalog.id });
            await insertStaffAudit(
              tx,
              { ...staff, tenantId: null },
              {
                action: 'department_catalog.create',
                targetType: 'department_catalog',
                targetId: entry!.id,
              },
            );
            const [inserted] = await tx
              .insert(departments)
              .values({
                tenantId,
                catalogId: entry!.id,
                name: body.name,
                description: body.description,
                active: true,
              })
              .returning({ id: departments.id });
            linked.push(inserted!.id);
          }

          for (const id of linked) {
            await insertStaffAudit(tx, audit, {
              action: 'station.link',
              targetType: 'department',
              targetId: id,
            });
          }
          return linked.length > 0 ? queryStations(tx, tenantId, linked) : [];
        });
        return reply.code(201).send({ items });
      } catch (error) {
        const refusal = await translateStationError(
          db,
          staff,
          error,
          'name' in body ? body.name : undefined,
        );
        if (!refusal) throw error;
        const { status, ...payload } = refusal;
        return reply.code(status).send(payload);
      }
    },
  );

  app.patch(
    '/backoffice/tenants/:id/stations/:stationId',
    {
      preHandler,
      schema: {
        params: stationParamsSchema,
        body: stationUpdateBodySchema,
        response: {
          200: stationRowSchema,
          ...staffErrors,
          409: stationRefusalSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, stationId } = request.params;
      const body = request.body;

      try {
        const updated = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const [current] = await tx
            .select()
            .from(departments)
            .where(and(eq(departments.tenantId, tenantId), eq(departments.id, stationId)))
            .for('update')
            .limit(1);
          if (!current) {
            throw new Refusal<StationRefusal>({ status: 404, code: 'station_not_found' });
          }
          if (body.name !== undefined && current.kind !== 'central' && body.name !== current.name) {
            throw new Refusal<StationRefusal>({ status: 409, code: 'name_from_catalog' });
          }
          if (body.active === false && current.kind === 'central') {
            throw new Refusal<StationRefusal>({ status: 409, code: 'cannot_deactivate_central' });
          }
          if (body.active === false && current.active) {
            const inUse = await queryInUse(tx, tenantId, stationId);
            if (inUse) {
              throw new Refusal<StationRefusal>({ status: 409, code: 'station_in_use', inUse });
            }
          }

          await tx
            .update(departments)
            .set({
              ...(body.name !== undefined && current.kind === 'central' ? { name: body.name } : {}),
              ...(body.description !== undefined ? { description: body.description } : {}),
              ...(body.active !== undefined ? { active: body.active } : {}),
            })
            .where(and(eq(departments.tenantId, tenantId), eq(departments.id, stationId)));

          const actions: StaffAuditAction[] = [];
          if (body.active === false && current.active) actions.push('station.unlink');
          else if (body.active === true && !current.active) actions.push('station.link');
          if (
            (body.name !== undefined && body.name !== current.name) ||
            (body.description !== undefined && body.description !== current.description)
          ) {
            actions.push('station.update');
          }
          for (const action of actions) {
            await insertStaffAudit(
              tx,
              { ...staff, tenantId },
              { action, targetType: 'department', targetId: stationId },
            );
          }

          const [row] = await queryStations(tx, tenantId, [stationId]);
          return row!;
        });
        return updated;
      } catch (error) {
        const refusal = await translateStationError(db, staff, error);
        if (!refusal) throw error;
        const { status, ...payload } = refusal;
        return reply.code(status).send(payload);
      }
    },
  );
}
