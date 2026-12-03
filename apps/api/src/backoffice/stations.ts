import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  apiErrorSchema,
  stationCreateBodySchema,
  stationRowSchema,
  stationUpdateBodySchema,
  stationsResponseSchema,
  type StaffAuditAction,
  type StationRow,
} from '@alocidadao/shared';
import { and, eq, ne, sql } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { DEPARTMENT_NAME_CONSTRAINT, isUniqueViolation, violatedConstraint } from '../db-errors.js';
import { Refusal } from '../panel/actions.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';

const { departments, tenants, workflowSteps, workflowVersions } = schema;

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
  | {
      status: 409;
      code:
        | 'department_name_taken'
        | 'station_in_use'
        | 'cannot_deactivate_central'
        | 'cannot_promote_inactive_station'
        | 'last_central_station';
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
  category_count: number;
  team_count: number;
  manager_count: number;
  published_workflow_count: number;
};

async function queryStations(
  tx: Transaction,
  tenantId: string,
  stationId?: string,
): Promise<StationRow[]> {
  const result = await tx.execute<StationQueryRow>(sql`
    SELECT d.id, d.name, d.kind, d.active, d.description,
      (SELECT count(*)::int FROM categories c
        WHERE c.tenant_id = d.tenant_id AND c.department_id = d.id) AS category_count,
      (SELECT count(*)::int FROM teams t
        WHERE t.tenant_id = d.tenant_id AND t.department_id = d.id) AS team_count,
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
      AND ${stationId ? sql`d.id = ${stationId}` : sql`true`}
    ORDER BY (d.kind = 'central') DESC, d.active DESC, d.name ASC, d.id ASC
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    active: row.active,
    description: row.description,
    categoryCount: Number(row.category_count),
    teamCount: Number(row.team_count),
    managerCount: Number(row.manager_count),
    publishedWorkflowCount: Number(row.published_workflow_count),
  }));
}

/** Rotas de gestão de postos (departments) da prefeitura no Backoffice. */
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
          201: stationRowSchema,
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
        const created = await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);

          if (body.kind === 'central') {
            await tx
              .update(departments)
              .set({ kind: 'regular' })
              .where(and(eq(departments.tenantId, tenantId), eq(departments.kind, 'central')));
          }

          const [inserted] = await tx
            .insert(departments)
            .values({
              tenantId,
              name: body.name,
              description: body.description,
              kind: body.kind,
              active: true,
            })
            .returning({ id: departments.id });

          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            {
              action: 'station.create',
              targetType: 'department',
              targetId: inserted!.id,
            },
          );

          const [row] = await queryStations(tx, tenantId, inserted!.id);
          return row!;
        });
        return reply.code(201).send(created);
      } catch (error) {
        if (error instanceof Refusal) {
          const { status, code } = error.refusal as StationRefusal;
          return reply.code(status).send({ code });
        }
        if (isUniqueViolation(error) && violatedConstraint(error) === DEPARTMENT_NAME_CONSTRAINT) {
          return reply.code(409).send({ code: 'department_name_taken' });
        }
        throw error;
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
          409: apiErrorSchema,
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

          const nextActive = body.active ?? current.active;
          const nextKind = body.kind ?? current.kind;

          if (body.kind === 'regular' && current.kind === 'central') {
            throw new Refusal<StationRefusal>({ status: 409, code: 'last_central_station' });
          }
          if (nextKind === 'central' && !nextActive) {
            throw new Refusal<StationRefusal>({
              status: 409,
              code:
                body.active === false
                  ? 'cannot_deactivate_central'
                  : 'cannot_promote_inactive_station',
            });
          }

          if (body.active === false && current.active) {
            const [used] = await tx
              .select({ id: workflowSteps.id })
              .from(workflowSteps)
              .innerJoin(workflowVersions, eq(workflowVersions.id, workflowSteps.versionId))
              .where(
                and(
                  eq(workflowSteps.tenantId, tenantId),
                  eq(workflowSteps.departmentId, stationId),
                  eq(workflowVersions.status, 'published'),
                ),
              )
              .limit(1);
            if (used) {
              throw new Refusal<StationRefusal>({ status: 409, code: 'station_in_use' });
            }
          }

          if (body.kind === 'central' && current.kind !== 'central') {
            await tx
              .update(departments)
              .set({ kind: 'regular' })
              .where(
                and(
                  eq(departments.tenantId, tenantId),
                  eq(departments.kind, 'central'),
                  ne(departments.id, stationId),
                ),
              );
          }

          await tx
            .update(departments)
            .set({
              ...(body.name !== undefined ? { name: body.name } : {}),
              ...(body.description !== undefined ? { description: body.description } : {}),
              ...(body.kind !== undefined ? { kind: body.kind } : {}),
              ...(body.active !== undefined ? { active: body.active } : {}),
            })
            .where(and(eq(departments.tenantId, tenantId), eq(departments.id, stationId)));

          const actions: StaffAuditAction[] = [];
          if (body.active === false && current.active) actions.push('station.deactivate');
          else if (body.active === true && !current.active) actions.push('station.reactivate');
          if (
            actions.length === 0 ||
            (body.kind !== undefined && body.kind !== current.kind) ||
            (body.name !== undefined && body.name !== current.name) ||
            (body.description !== undefined && body.description !== current.description)
          ) {
            actions.push('station.update');
          }

          for (const action of actions) {
            await insertStaffAudit(
              tx,
              { ...staff, tenantId },
              {
                action,
                targetType: 'department',
                targetId: stationId,
              },
            );
          }

          const [row] = await queryStations(tx, tenantId, stationId);
          return row!;
        });
        return updated;
      } catch (error) {
        if (error instanceof Refusal) {
          const { status, code } = error.refusal as StationRefusal;
          return reply.code(status).send({ code });
        }
        if (isUniqueViolation(error) && violatedConstraint(error) === DEPARTMENT_NAME_CONSTRAINT) {
          return reply.code(409).send({ code: 'department_name_taken' });
        }
        throw error;
      }
    },
  );
}
