import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  CENTRAL_DEPARTMENT_NAME,
  apiErrorSchema,
  catalogEntryCreateBodySchema,
  catalogEntryUpdateBodySchema,
  catalogEntrySchema,
  catalogRefusalSchema,
  departmentCatalogResponseSchema,
  departmentNameKey,
  type CatalogEntry,
  type StaffAuditAction,
} from '@alocidadao/shared';
import { eq, sql } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  DEPARTMENT_CATALOG_NAME_CONSTRAINT,
  DEPARTMENT_NAME_CONSTRAINT,
  isPgError,
  isUniqueViolation,
  violatedConstraint,
} from '../db-errors.js';
import { Refusal } from '../panel/actions.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';

const { departmentCatalog } = schema;

const entryParamsSchema = z.object({ id: z.uuid() });

const staffErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
} as const;

type CatalogRefusalCode =
  | { status: 404; code: 'catalog_entry_not_found' }
  | { status: 409; code: 'catalog_name_taken'; catalogId: string; catalogActive: boolean }
  | { status: 409; code: 'catalog_in_use' | 'department_name_taken' | 'reserved_name' };

/** O nome da secretaria central não vira entrada do catálogo (a central fica fora dele). */
export function isReservedDepartmentName(name: string): boolean {
  return departmentNameKey(name) === departmentNameKey(CENTRAL_DEPARTMENT_NAME);
}

type CatalogQueryRow = {
  id: string;
  name: string;
  description: string | null;
  active: boolean;
  origin: CatalogEntry['origin'];
  system_key: string | null;
  tenant_count: number;
};

/** Entradas do catálogo com quantas prefeituras as têm ligadas (secretaria ativa). */
export async function queryCatalog(tx: Transaction, entryId?: string): Promise<CatalogEntry[]> {
  // A RLS de departments só mostra a prefeitura do contexto: a contagem entre prefeituras vem da
  // função do banco department_catalog_tenant_count (só para a equipe Alô Cidadão).
  const result = await tx.execute<CatalogQueryRow>(sql`
    SELECT c.id, c.name, c.description, c.active, c.origin, c.system_key,
      department_catalog_tenant_count(c.id) AS tenant_count
    FROM department_catalog c
    WHERE ${entryId ? sql`c.id = ${entryId}` : sql`true`}
    ORDER BY c.name_key, c.id
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    description: row.description,
    active: row.active,
    origin: row.origin,
    systemKey: row.system_key,
    tenantCount: Number(row.tenant_count),
  }));
}

/** Entrada que já tem o nome (sem diferenciar maiúsculas, acentos e espaços). */
export async function entryWithName(
  tx: Transaction,
  name: string,
): Promise<{ id: string; active: boolean } | undefined> {
  const [row] = await tx
    .select({ id: departmentCatalog.id, active: departmentCatalog.active })
    .from(departmentCatalog)
    .where(eq(departmentCatalog.nameKey, sql`department_name_key(${name})`))
    .limit(1);
  return row;
}

/** Converte os erros do banco do catálogo em recusa da API. */
async function translateCatalogError(
  db: Database,
  staff: { userId: string; platformRole: 'admin' | 'support' },
  error: unknown,
  name: string | undefined,
): Promise<CatalogRefusalCode | undefined> {
  if (error instanceof Refusal) return error.refusal as CatalogRefusalCode;
  if (isPgError(error, '23514', 'catalog_in_use')) {
    return { status: 409, code: 'catalog_in_use' };
  }
  if (!isUniqueViolation(error)) return undefined;
  const constraint = violatedConstraint(error);
  if (constraint === DEPARTMENT_CATALOG_NAME_CONSTRAINT && name) {
    const entry = await withContext(db, staff, (tx) => entryWithName(tx, name));
    if (entry) {
      return {
        status: 409,
        code: 'catalog_name_taken',
        catalogId: entry.id,
        catalogActive: entry.active,
      };
    }
  }
  // Renomear para o nome da secretaria central de alguma prefeitura.
  if (constraint === DEPARTMENT_NAME_CONSTRAINT) {
    return { status: 409, code: 'department_name_taken' };
  }
  return undefined;
}

/** Rotas do catálogo geral de secretarias: a equipe lê, só o Admin escreve. */
export function registerDepartmentCatalogRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/backoffice/department-catalog',
    {
      preHandler,
      schema: { response: { 200: departmentCatalogResponseSchema, ...staffErrors } },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const items = await withContext(db, staff, (tx) => queryCatalog(tx));
      return { items };
    },
  );

  app.post(
    '/backoffice/department-catalog',
    {
      preHandler,
      schema: {
        body: catalogEntryCreateBodySchema,
        response: {
          201: catalogEntrySchema,
          ...staffErrors,
          404: apiErrorSchema,
          409: catalogRefusalSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const body = request.body;
      if (isReservedDepartmentName(body.name)) {
        return reply.code(409).send({ code: 'reserved_name' });
      }
      try {
        const created = await withContext(db, staff, async (tx) => {
          const [inserted] = await tx
            .insert(departmentCatalog)
            .values({ name: body.name, description: body.description, origin: 'created' })
            .returning({ id: departmentCatalog.id });
          await insertStaffAudit(
            tx,
            { ...staff, tenantId: null },
            {
              action: 'department_catalog.create',
              targetType: 'department_catalog',
              targetId: inserted!.id,
            },
          );
          const [row] = await queryCatalog(tx, inserted!.id);
          return row!;
        });
        return reply.code(201).send(created);
      } catch (error) {
        const refusal = await translateCatalogError(db, staff, error, body.name);
        if (!refusal) throw error;
        const { status, ...payload } = refusal;
        return reply.code(status).send(payload);
      }
    },
  );

  app.patch(
    '/backoffice/department-catalog/:id',
    {
      preHandler,
      schema: {
        params: entryParamsSchema,
        body: catalogEntryUpdateBodySchema,
        response: {
          200: catalogEntrySchema,
          ...staffErrors,
          404: apiErrorSchema,
          409: catalogRefusalSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id } = request.params;
      const body = request.body;
      if (body.name !== undefined && isReservedDepartmentName(body.name)) {
        return reply.code(409).send({ code: 'reserved_name' });
      }
      try {
        const updated = await withContext(db, staff, async (tx) => {
          const [current] = await tx
            .select()
            .from(departmentCatalog)
            .where(eq(departmentCatalog.id, id))
            .for('update')
            .limit(1);
          if (!current) {
            throw new Refusal<CatalogRefusalCode>({ status: 404, code: 'catalog_entry_not_found' });
          }
          await tx
            .update(departmentCatalog)
            .set({
              ...(body.name !== undefined ? { name: body.name } : {}),
              ...(body.description !== undefined ? { description: body.description } : {}),
              ...(body.active !== undefined ? { active: body.active } : {}),
            })
            .where(eq(departmentCatalog.id, id));

          const actions: StaffAuditAction[] = [];
          if (body.active === false && current.active)
            actions.push('department_catalog.deactivate');
          else if (body.active === true && !current.active) {
            actions.push('department_catalog.reactivate');
          }
          if (
            (body.name !== undefined && body.name !== current.name) ||
            (body.description !== undefined && body.description !== current.description)
          ) {
            actions.push('department_catalog.update');
          }
          for (const action of actions) {
            await insertStaffAudit(
              tx,
              { ...staff, tenantId: null },
              {
                action,
                targetType: 'department_catalog',
                targetId: id,
              },
            );
          }
          const [row] = await queryCatalog(tx, id);
          return row!;
        });
        return updated;
      } catch (error) {
        const refusal = await translateCatalogError(db, staff, error, body.name);
        if (!refusal) throw error;
        const { status, ...payload } = refusal;
        return reply.code(status).send(payload);
      }
    },
  );
}
