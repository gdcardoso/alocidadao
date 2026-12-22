import { agentAppResponseSchema, isApkUrl } from '@alocidadao/shared';
import type { FastifyInstance } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import type { InviteLinks } from '../messaging/invites.js';

/**
 * `GET /public/agent-app`: onde o agente baixa o app Android, sem login. É o mesmo link do convite
 * por e-mail (`AGENT_APP_PLAY_URL`), para o painel e a tela de entrada não divergirem dele.
 */
export function registerAgentAppRoute(
  instance: FastifyInstance,
  { links }: { links: InviteLinks },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();

  app.get(
    '/public/agent-app',
    { schema: { response: { 200: agentAppResponseSchema } } },
    async (_request, reply) => {
      // Muda só com a configuração do ambiente.
      reply.header('Cache-Control', 'public, max-age=300');
      const androidUrl = links.playStoreUrl;
      return { androidUrl, androidIsApk: androidUrl !== null && isApkUrl(androidUrl) };
    },
  );
}
