import type { Database } from '@alocidadao/db';
import { apiErrorSchema, uploadResponseSchema } from '@alocidadao/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAuth } from '../auth/plugin.js';
import { newTransitionPhotoKey, type Storage } from '../storage/s3.js';
import { requirePanelMember } from './member.js';

/**
 * Upload direto ao armazenamento para as fotos das transições do painel (#11), no mesmo modelo
 * do app de campo (`/agent/uploads`): devolve um PUT pré-assinado de 600 s numa chave do prefixo
 * da prefeitura. A foto só vale depois que a transição a grava (o engine confere a chave).
 */
export function registerPanelUploadRoutes(
  instance: FastifyInstance,
  { db, storage }: { db: Database; storage?: Storage },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.post(
    '/panel/uploads',
    {
      preHandler: requireAuth(['panel']),
      schema: {
        response: {
          200: uploadResponseSchema,
          400: apiErrorSchema,
          401: apiErrorSchema,
          403: apiErrorSchema,
          503: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      // Gestor e administrador da prefeitura: os papéis que fazem transições no painel.
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      if (identity.role === 'manager' && !identity.departmentIds?.length) {
        return reply.code(403).send({ code: 'forbidden_transition' });
      }
      if (!storage) return reply.code(503).send({ code: 'storage_not_configured' });
      const key = newTransitionPhotoKey(identity.tenantId);
      const { url, headers } = await storage.presignUpload(key);
      return { key, url, headers };
    },
  );
}
