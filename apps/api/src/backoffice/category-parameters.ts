import { schema, withContext, type Database } from '@alocidadao/db';
import {
  apiErrorSchema,
  categoryClusterRadiusUpdateBodySchema,
  categoryRowSchema,
  type PlatformRole,
} from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Refusal } from '../panel/actions.js';
import { loadCategories } from '../panel/admin.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';
import { staffPanelIdentity } from './tenant-lists.js';
import { ensureTenant } from './workflows.js';

// Parâmetros da prefeitura configurados pela equipe Alô Cidadão (aba "Parâmetros" do backoffice).
// Hoje: o raio de duplicidade de cada categoria (#12), que o painel da prefeitura só mostra.

const { categories } = schema;

const categoryParamsSchema = z.object({ id: z.uuid(), categoryId: z.uuid() });

type PlatformStaff = { userId: string; platformRole: PlatformRole };

type CategoryParameterRefusal = { status: 404; code: 'tenant_not_found' | 'category_not_found' };

/** Grava o raio e a auditoria (só quando muda), na transação da equipe interna. */
async function saveClusterRadius(
  db: Database,
  staff: PlatformStaff,
  tenantId: string,
  categoryId: string,
  clusterRadiusM: number,
): Promise<void> {
  await withContext(db, { ...staff, tenantId }, async (tx) => {
    await ensureTenant(tx, tenantId);
    const [current] = await tx
      .select({ clusterRadiusM: categories.clusterRadiusM })
      .from(categories)
      .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)))
      .for('update')
      .limit(1);
    if (!current) {
      throw new Refusal<CategoryParameterRefusal>({ status: 404, code: 'category_not_found' });
    }
    // Salvar o mesmo valor não muda nada nem entra na auditoria.
    if (current.clusterRadiusM === clusterRadiusM) return;

    await tx
      .update(categories)
      .set({ clusterRadiusM })
      .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)));
    await insertStaffAudit(
      tx,
      { ...staff, tenantId },
      {
        action: 'category.cluster_radius_update',
        targetType: 'category',
        targetId: categoryId,
        details: { fromRadiusM: current.clusterRadiusM, toRadiusM: clusterRadiusM },
      },
    );
  });
}

export function registerCategoryParameterRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.patch(
    '/backoffice/tenants/:id/categories/:categoryId/cluster-radius',
    {
      preHandler,
      schema: {
        params: categoryParamsSchema,
        body: categoryClusterRadiusUpdateBodySchema,
        response: {
          200: categoryRowSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          404: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id: tenantId, categoryId } = request.params;
      const { clusterRadiusM } = request.body;

      try {
        await saveClusterRadius(db, staff, tenantId, categoryId, clusterRadiusM);
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as CategoryParameterRefusal;
          return reply.code(ref.status).send({ code: ref.code });
        }
        throw error;
      }

      const { items } = await loadCategories(db, staffPanelIdentity(staff, tenantId));
      const updated = items.find((c) => c.id === categoryId);
      // Apagada entre a gravação e a leitura: mesmo código de quando não existe.
      if (!updated) return reply.code(404).send({ code: 'category_not_found' });
      return updated;
    },
  );
}
