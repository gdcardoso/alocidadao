import { schema, withContext, type Database } from '@alocidadao/db';
import { apiErrorSchema, categoryQuestionsBodySchema, categoryRowSchema } from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import type { FastifyInstance, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { Refusal } from '../panel/actions.js';
import { loadCategories } from '../panel/admin.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';
import { staffPanelIdentity } from './tenant-lists.js';
import { ensureTenant, type WorkflowRefusal } from './workflows.js';

const { categories } = schema;

const categoryParamsSchema = z.object({ id: z.uuid(), categoryId: z.uuid() });

/**
 * Perguntas de sim/não da abertura (#11). Só o Admin da plataforma troca a lista inteira; o
 * banco repete a regra (`categories_questions_guard`), já que a prefeitura edita o resto da
 * categoria pelo painel.
 */
export function registerCategoryQuestionRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.put(
    '/backoffice/tenants/:id/categories/:categoryId/questions',
    {
      preHandler,
      schema: {
        params: categoryParamsSchema,
        body: categoryQuestionsBodySchema,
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
      const { questions } = request.body;

      try {
        await withContext(db, { ...staff, tenantId }, async (tx) => {
          await ensureTenant(tx, tenantId);
          const updated = await tx
            .update(categories)
            .set({ extraFields: questions })
            .where(and(eq(categories.tenantId, tenantId), eq(categories.id, categoryId)))
            .returning({ id: categories.id });
          if (updated.length === 0) {
            throw new Refusal<WorkflowRefusal>({ status: 404, code: 'category_not_found' });
          }
          // Sem o texto das perguntas nos detalhes: a gestão da prefeitura lê a auditoria.
          await insertStaffAudit(
            tx,
            { ...staff, tenantId },
            { action: 'category.questions_update', targetType: 'category', targetId: categoryId },
          );
        });
      } catch (error) {
        if (error instanceof Refusal) {
          const ref = error.refusal as WorkflowRefusal;
          if (ref.status === 404) return reply.code(404).send({ code: ref.code });
        }
        throw error;
      }

      const { items } = await loadCategories(db, staffPanelIdentity(staff, tenantId));
      return items.find((category) => category.id === categoryId)!;
    },
  );
}
