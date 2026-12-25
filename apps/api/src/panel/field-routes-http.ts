import type { Database } from '@alocidadao/db';
import {
  apiErrorSchema,
  createRouteBodySchema,
  createRouteResponseSchema,
  nearbyQuerySchema,
  nearbyResponseSchema,
  reorderRouteBodySchema,
  routeDetailSchema,
  routeErrorSchema,
  routeListQuerySchema,
  routeListResponseSchema,
} from '@alocidadao/shared';
import type { FastifyInstance, FastifyReply } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { requireAuth } from '../auth/plugin.js';
import { z } from 'zod';
import {
  createRoute,
  listRoutes,
  loadRoute,
  removeRouteStop,
  reorderRoute,
  type FieldRouteError,
} from './field-routes.js';
import { requirePanelMember } from './member.js';
import { loadNearby } from './triage.js';

const panelErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
} as const;

const routeErrors = {
  ...panelErrors,
  404: routeErrorSchema,
  409: routeErrorSchema,
  422: routeErrorSchema,
} as const;

/** Envia a recusa com o corpo `{ code }` e, no 409 das paradas, a lista delas. */
const sendRouteError = (reply: FastifyReply, error: FieldRouteError) =>
  reply
    .code(error.status)
    .send(
      'unavailable' in error
        ? { code: error.code, unavailable: error.unavailable }
        : { code: error.code },
    );

/** Roteiros no painel da prefeitura (#13): montar a partir da Triagem e acompanhar. */
export function registerPanelFieldRouteRoutes(instance: FastifyInstance, { db }: { db: Database }) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const panelAuth = requireAuth(['panel']);

  app.get(
    '/panel/triage/nearby',
    {
      preHandler: panelAuth,
      schema: {
        querystring: nearbyQuerySchema,
        response: {
          200: nearbyResponseSchema,
          ...panelErrors,
          404: apiErrorSchema,
          409: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await loadNearby(db, identity, request.query);
      if (result === undefined) return reply.code(404).send({ code: 'occurrence_not_found' });
      if (result === null) return reply.code(409).send({ code: 'occurrence_unavailable' });
      return result;
    },
  );

  app.post(
    '/panel/routes',
    {
      preHandler: panelAuth,
      schema: {
        body: createRouteBodySchema,
        response: { 200: createRouteResponseSchema, ...routeErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await createRoute(db, identity, request.body);
      if ('error' in result) {
        if (result.error.code === 'route_stops_unavailable') {
          request.log.warn(
            { tenantId: identity.tenantId, unavailable: result.error.unavailable.length },
            'route_stops_unavailable',
          );
        }
        return sendRouteError(reply, result.error);
      }
      request.log.info(
        {
          tenantId: identity.tenantId,
          routeId: result.ok.routeId,
          stopCount: result.ok.workOrderIds.length,
          teamId: request.body.teamId,
        },
        'route.created',
      );
      return result.ok;
    },
  );

  app.get(
    '/panel/routes',
    {
      preHandler: panelAuth,
      schema: {
        querystring: routeListQuerySchema,
        response: { 200: routeListResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return listRoutes(db, identity, request.query);
    },
  );

  app.get(
    '/panel/routes/:id',
    {
      preHandler: panelAuth,
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 200: routeDetailSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const route = await loadRoute(db, identity, request.params.id);
      if (!route) return reply.code(404).send({ code: 'route_not_found' });
      return route;
    },
  );

  app.put(
    '/panel/routes/:id/order',
    {
      preHandler: panelAuth,
      schema: {
        params: z.object({ id: z.uuid() }),
        body: reorderRouteBodySchema,
        response: { 200: routeDetailSchema, ...routeErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await reorderRoute(db, identity, request.params.id, request.body);
      if ('error' in result) return sendRouteError(reply, result.error);
      request.log.info(
        { tenantId: identity.tenantId, routeId: request.params.id },
        'route.reordered',
      );
      return result.ok;
    },
  );

  app.post(
    '/panel/routes/:id/stops/:workOrderId/remove',
    {
      preHandler: panelAuth,
      schema: {
        params: z.object({ id: z.uuid(), workOrderId: z.uuid() }),
        response: { 200: routeDetailSchema, ...routeErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const { id, workOrderId } = request.params;
      const result = await removeRouteStop(db, identity, id, workOrderId);
      if ('error' in result) return sendRouteError(reply, result.error);
      request.log.info(
        { tenantId: identity.tenantId, routeId: id, workOrderId },
        'route.stop_removed',
      );
      return result.ok;
    },
  );
}
