import type { Database } from '@alocidadao/db';
import {
  apiErrorSchema,
  occurrenceWorkflowSchema,
  panelWorkflowReadOnlySchema,
  reclassifyBodySchema,
  reclassifyResponseSchema,
  stationQueueQuerySchema,
  stationQueueResponseSchema,
  workflowTransitionBodySchema,
  workflowTransitionResponseSchema,
} from '@alocidadao/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../auth/plugin.js';
import type { Storage } from '../storage/s3.js';
import {
  executeWorkflowTransition,
  loadOccurrenceWorkflow,
  loadPanelWorkflowReadOnly,
  loadStationQueue,
  reclassifyOccurrence,
  type WorkflowEngineError,
} from '../workflow/engine.js';
import { requirePanelMember } from './member.js';

const idParamsSchema = z.object({ id: z.uuid() });
const workflowReadQuerySchema = z.object({ versionId: z.uuid().optional() });

const panelErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
} as const;

const engineErrors = {
  ...panelErrors,
  404: apiErrorSchema,
  409: apiErrorSchema,
  422: apiErrorSchema,
  503: apiErrorSchema,
} as const;

const sendEngineError = (reply: FastifyReply, { error }: WorkflowEngineError) =>
  reply.code(error.status).send({ code: error.code });

/** Rotas de workflow e fila do posto no painel da prefeitura (`/panel/*`). */
export function registerPanelWorkflowRoutes(
  instance: FastifyInstance,
  { db, storage }: { db: Database; storage?: Storage },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const panelAuth = requireAuth(['panel']);

  app.get(
    '/panel/occurrences/:id/workflow',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: occurrenceWorkflowSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const data = await loadOccurrenceWorkflow(db, identity, request.params.id, storage);
      if (!data) return reply.code(404).send({ code: 'occurrence_not_found' });
      return data;
    },
  );

  app.post(
    '/panel/occurrences/:id/workflow/transitions',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: workflowTransitionBodySchema,
        response: { 200: workflowTransitionResponseSchema, ...engineErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await executeWorkflowTransition(
        db,
        identity,
        request.params.id,
        request.body,
        storage,
      );
      if ('error' in result) return sendEngineError(reply, result);
      return result.ok;
    },
  );

  app.post(
    '/panel/occurrences/:id/reclassify',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: reclassifyBodySchema,
        response: { 200: reclassifyResponseSchema, ...engineErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await reclassifyOccurrence(db, identity, request.params.id, request.body);
      if ('error' in result) return sendEngineError(reply, result);
      return result.ok;
    },
  );

  app.get(
    '/panel/stations/:id/queue',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        querystring: stationQueueQuerySchema,
        response: { 200: stationQueueResponseSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const queue = await loadStationQueue(db, identity, request.params.id, request.query);
      if (!queue) return reply.code(404).send({ code: 'station_not_found' });
      return queue;
    },
  );

  app.get(
    '/panel/workflows/:id',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        querystring: workflowReadQuerySchema,
        response: { 200: panelWorkflowReadOnlySchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const wf = await loadPanelWorkflowReadOnly(
        db,
        identity,
        request.params.id,
        request.query.versionId,
      );
      if (!wf) return reply.code(404).send({ code: 'workflow_not_found' });
      return wf;
    },
  );
}
