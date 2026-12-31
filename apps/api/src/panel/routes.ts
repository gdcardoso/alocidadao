import type { Database } from '@alocidadao/db';
import {
  apiErrorSchema,
  geocodeQuerySchema,
  geocodeResponseSchema,
  assignBodySchema,
  agentCreateBodySchema,
  agentRowSchema,
  agentUpdateBodySchema,
  agentsResponseSchema,
  assignResponseSchema,
  departmentsResponseSchema,
  dismissSuggestionBodySchema,
  mergeBodySchema,
  mergeResponseSchema,
  occurrenceDetailSchema,
  occurrenceMapQuerySchema,
  occurrenceMapResponseSchema,
  occurrenceSummaryQuerySchema,
  occurrenceSummarySchema,
  neighborhoodsResponseSchema,
  tenantProfileSchema,
  panelContextSchema,
  panelCountsSchema,
  panelNotificationsResponseSchema,
  panelSearchResponseSchema,
  impedimentDetailSchema,
  categoryOptionsResponseSchema,
  inProgressQuerySchema,
  inProgressResponseSchema,
  utilityPendingQuerySchema,
  utilityPendingResponseSchema,
  requestListQuerySchema,
  requestListResponseSchema,
  publishBodySchema,
  reassignBodySchema,
  rescheduleBodySchema,
  rejectBodySchema,
  reviewDetailSchema,
  reworkBodySchema,
  splitBodySchema,
  splitResponseSchema,
  teamCreateBodySchema,
  teamActiveWorkResponseSchema,
  teamErrorBodySchema,
  teamEventsResponseSchema,
  teamReactivateBodySchema,
  teamSummarySchema,
  teamUpdateBodySchema,
  teamsResponseSchema,
  teamOptionsResponseSchema,
  triageQuerySchema,
  triageResponseSchema,
  workOrderResultSchema,
  workQueueQuerySchema,
  workQueueResponseSchema,
  fieldReportDismissResultSchema,
} from '@alocidadao/shared';
import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import { requireAuth } from '../auth/plugin.js';
import { registerPanelInviteRoutes } from '../invites/routes.js';
import { loadGeocodeArea, type Geocoder } from './geocode.js';
import { sendInvite } from '../invites/send.js';
import type { EmailSender } from '../messaging/email.js';
import type { InviteLinks } from '../messaging/invites.js';
import type { Storage } from '../storage/s3.js';
import {
  assignOccurrence,
  dismissSuggestion,
  mergeOccurrences,
  rejectOccurrence,
  splitOccurrence,
  type ActionError,
} from './actions.js';
import { registerAdminRoutes } from './admin.js';
import { loadPanelContext, loadPanelCounts } from './context.js';
import { dismissFieldReport } from './field-reports.js';
import { loadCategoryOptions, loadInProgress, loadRequestList } from './lists.js';
import { loadUtilityPending } from './utility-pending.js';
import { panelDbContext, requirePanelMember } from './member.js';
import {
  loadNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from './notifications.js';
import { loadTenantProfile } from './profile.js';
import {
  loadOccurrenceDetail,
  loadNeighborhoods,
  loadOccurrenceMap,
  loadOccurrenceSummary,
  loadTeamOptions,
  searchOccurrences,
} from './occurrences.js';
import {
  addAgent,
  createTeam,
  deactivateTeam,
  loadDepartments,
  loadTeamActiveWork,
  loadTeamAgents,
  loadTeamEvents,
  loadTeams,
  reactivateTeam,
  updateAgent,
  updateTeam,
  type TeamsResult,
} from './teams.js';
import { loadTriage } from './triage.js';
import {
  publishWorkOrder,
  reassignWorkOrder,
  requestRework,
  rescheduleWorkOrder,
} from './work-order-actions.js';
import { loadImpedimentDetail, loadReviewDetail, loadWorkQueue } from './work-orders.js';
import { registerPanelUploadRoutes } from './uploads.js';
import { registerPanelWorkflowRoutes } from './workflow-routes.js';
import { registerPanelFieldRouteRoutes } from './field-routes-http.js';

export interface PanelDeps {
  /** Banco como app_user (RLS). */
  db: Database;
  /** Sem ele, as miniaturas dos relatos saem sem URL (`photoUrl: null`). */
  storage?: Storage;
  /** Envio dos convites (gestor e agente). */
  email: EmailSender;
  /** Endereços dos botões do convite. */
  invites: InviteLinks;
  /** Endereço → ponto da base (A214). Sem ele, /panel/geocode responde 503. */
  geocoder?: Geocoder;
}

const occurrenceParamsSchema = z.object({ id: z.uuid() });
const idParamsSchema = z.object({ id: z.uuid() });
const searchQuerySchema = z.object({ q: z.string().max(200).default('') });

/** Recusas comuns a toda rota do painel. */
const panelErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
} as const;

/** Recusas das ações sobre ocorrência. */
const actionErrors = {
  ...panelErrors,
  404: apiErrorSchema,
  409: apiErrorSchema,
  422: apiErrorSchema,
} as const;

const sendActionError = (reply: FastifyReply, { error }: ActionError) =>
  reply.code(error.status).send({ code: error.code });

const userParamsSchema = z.object({ userId: z.uuid() });

/** Erro de equipe: o código e os campos extras de cada um (`teamErrorBodySchema`), sem o status. */
const sendTeamsError = (
  reply: FastifyReply,
  { error }: Extract<TeamsResult<unknown>, { error: unknown }>,
) => {
  const { status, ...body } = error;
  return reply.code(status).send(body);
};

/** Quantas vezes mover/desativar esbarra em atividade em andamento (#23). */
const logTeamRefusal = (
  request: FastifyRequest<{ Params: { id: string } }>,
  error: Extract<TeamsResult<unknown>, { error: unknown }>['error'],
) => {
  if (error.code === 'team_has_active_work_orders') {
    request.log.warn(
      { teamId: request.params.id, count: error.count },
      'equipe com atividade em andamento',
    );
  }
};

/**
 * Rotas do painel da prefeitura (/panel/*). Todas exigem token do painel e vínculo ativo de
 * gestor ou admin na prefeitura do cabeçalho `x-tenant-id` (em implantação ou ativa).
 */
export function registerPanelRoutes(instance: FastifyInstance, deps: PanelDeps) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const { db, storage, email, invites, geocoder } = deps;
  const panelAuth = requireAuth(['panel']);

  app.get(
    '/panel/context',
    { preHandler: panelAuth, schema: { response: { 200: panelContextSchema, ...panelErrors } } },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadPanelContext(db, identity);
    },
  );

  app.get(
    '/panel/counts',
    { preHandler: panelAuth, schema: { response: { 200: panelCountsSchema, ...panelErrors } } },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadPanelCounts(db, identity);
    },
  );

  app.get(
    '/panel/notifications',
    {
      preHandler: panelAuth,
      schema: { response: { 200: panelNotificationsResponseSchema, ...panelErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadNotifications(db, identity);
    },
  );

  app.post(
    '/panel/notifications/read-all',
    { preHandler: panelAuth, schema: { response: { 204: z.null(), ...panelErrors } } },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      await markAllNotificationsRead(db, identity);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/panel/notifications/:id/read',
    {
      preHandler: panelAuth,
      schema: {
        params: z.object({ id: z.uuid() }),
        response: { 204: z.null(), ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      if (!(await markNotificationRead(db, identity, request.params.id))) {
        return reply.code(404).send({ code: 'notification_not_found' });
      }
      return reply.code(204).send(null);
    },
  );

  app.get(
    '/panel/occurrences',
    {
      preHandler: panelAuth,
      schema: {
        querystring: occurrenceMapQuerySchema,
        response: { 200: occurrenceMapResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadOccurrenceMap(db, identity, request.query);
    },
  );

  app.get(
    '/panel/occurrences/summary',
    {
      preHandler: panelAuth,
      schema: {
        querystring: occurrenceSummaryQuerySchema,
        response: { 200: occurrenceSummarySchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadOccurrenceSummary(db, identity, request.query);
    },
  );

  app.get(
    '/panel/in-progress',
    {
      preHandler: panelAuth,
      schema: {
        querystring: inProgressQuerySchema,
        response: { 200: inProgressResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadInProgress(db, identity, request.query);
    },
  );

  app.get(
    '/panel/utility-pending',
    {
      preHandler: panelAuth,
      schema: {
        querystring: utilityPendingQuerySchema,
        response: { 200: utilityPendingResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadUtilityPending(db, identity, request.query);
    },
  );

  app.get(
    '/panel/category-options',
    {
      preHandler: panelAuth,
      schema: { response: { 200: categoryOptionsResponseSchema, ...panelErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadCategoryOptions(db, identity);
    },
  );

  app.get(
    '/panel/tenant-profile',
    {
      preHandler: panelAuth,
      schema: { response: { 200: tenantProfileSchema, ...panelErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const profile = await loadTenantProfile(db, identity);
      if (!profile) return reply.code(403).send({ code: 'not_a_member' });
      return profile;
    },
  );

  app.get(
    '/panel/neighborhoods',
    {
      preHandler: panelAuth,
      schema: { response: { 200: neighborhoodsResponseSchema, ...panelErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadNeighborhoods(db, identity);
    },
  );

  app.get(
    '/panel/requests',
    {
      preHandler: panelAuth,
      schema: {
        querystring: requestListQuerySchema,
        response: { 200: requestListResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadRequestList(db, identity, request.query);
    },
  );

  app.get(
    '/panel/search',
    {
      preHandler: panelAuth,
      schema: {
        querystring: searchQuerySchema,
        response: { 200: panelSearchResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return searchOccurrences(db, identity, request.query.q);
    },
  );

  app.get(
    '/panel/occurrences/:id',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        response: { 200: occurrenceDetailSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const detail = await loadOccurrenceDetail(db, storage, identity, request.params.id);
      if (!detail) return reply.code(404).send({ code: 'occurrence_not_found' });
      return detail;
    },
  );

  app.get(
    '/panel/occurrences/:id/teams',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        querystring: z.object({ departmentId: z.uuid().optional() }),
        response: { 200: teamOptionsResponseSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const options = await loadTeamOptions(
        db,
        identity,
        request.params.id,
        request.query.departmentId,
      );
      if (!options) return reply.code(404).send({ code: 'occurrence_not_found' });
      return options;
    },
  );

  app.get(
    '/panel/triage',
    {
      preHandler: panelAuth,
      schema: {
        querystring: triageQuerySchema,
        response: { 200: triageResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadTriage(db, identity, request.query);
    },
  );

  app.post(
    '/panel/occurrences/:id/assign',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        body: assignBodySchema,
        response: { 200: assignResponseSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await assignOccurrence(db, identity, request.params.id, request.body);
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  app.post(
    '/panel/occurrences/:id/reject',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        body: rejectBodySchema,
        response: { 204: z.null(), ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await rejectOccurrence(db, identity, request.params.id, request.body.reason);
      if ('error' in result) return sendActionError(reply, result);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/panel/occurrences/:id/merge',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        body: mergeBodySchema,
        response: { 200: mergeResponseSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await mergeOccurrences(
        db,
        identity,
        request.params.id,
        request.body.otherOccurrenceId,
      );
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  app.post(
    '/panel/occurrences/:id/dismiss-suggestion',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        body: dismissSuggestionBodySchema,
        response: {
          204: z.null(),
          ...panelErrors,
          404: apiErrorSchema,
          409: apiErrorSchema,
          422: apiErrorSchema,
        },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await dismissSuggestion(
        db,
        identity,
        request.params.id,
        request.body.otherOccurrenceId,
      );
      if ('error' in result) return sendActionError(reply, result);
      return reply.code(204).send(null);
    },
  );

  app.post(
    '/panel/occurrences/:id/split',
    {
      preHandler: panelAuth,
      schema: {
        params: occurrenceParamsSchema,
        body: splitBodySchema,
        response: { 200: splitResponseSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await splitOccurrence(
        db,
        identity,
        request.params.id,
        request.body.requestIds,
      );
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  app.get(
    '/panel/reviews',
    {
      preHandler: panelAuth,
      schema: {
        querystring: workQueueQuerySchema,
        response: { 200: workQueueResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadWorkQueue(db, identity, 'awaiting_review', request.query);
    },
  );

  app.get(
    '/panel/reviews/:id',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: reviewDetailSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const detail = await loadReviewDetail(db, identity, request.params.id, storage);
      if (!detail) return reply.code(404).send({ code: 'work_order_not_found' });
      return detail;
    },
  );

  app.post(
    '/panel/work-orders/:id/publish',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: publishBodySchema,
        response: { 200: workOrderResultSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await publishWorkOrder(db, identity, request.params.id, request.body);
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  app.post(
    '/panel/work-orders/:id/rework',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: reworkBodySchema,
        response: { 200: workOrderResultSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await requestRework(db, identity, request.params.id, request.body);
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  app.get(
    '/panel/impediments',
    {
      preHandler: panelAuth,
      schema: {
        querystring: workQueueQuerySchema,
        response: { 200: workQueueResponseSchema, ...panelErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadWorkQueue(db, identity, 'impeded', request.query);
    },
  );

  app.get(
    '/panel/impediments/:id',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: impedimentDetailSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const detail = await loadImpedimentDetail(db, identity, request.params.id, storage);
      if (!detail) return reply.code(404).send({ code: 'work_order_not_found' });
      return detail;
    },
  );

  app.post(
    '/panel/work-orders/:id/reassign',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: reassignBodySchema,
        response: { 200: workOrderResultSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await reassignWorkOrder(db, identity, request.params.id, request.body);
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  // Registro de campo que chegou depois de a atividade mudar (#22): o gestor viu e dispensa.
  app.post(
    '/panel/field-reports/:id/dismiss',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: fieldReportDismissResultSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await dismissFieldReport(db, identity, request.params.id);
      if ('error' in result) return reply.code(404).send({ code: result.error });
      // Já dispensado: nada mudou, então o modo suporte não audita.
      if (!result.changed) request.auditSkip = true;
      return result.ok;
    },
  );

  app.post(
    '/panel/work-orders/:id/reschedule',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: rescheduleBodySchema,
        response: { 200: workOrderResultSchema, ...actionErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await rescheduleWorkOrder(db, identity, request.params.id, request.body);
      if ('error' in result) return sendActionError(reply, result);
      return result.ok;
    },
  );

  const teamErrors = {
    ...panelErrors,
    404: apiErrorSchema,
    409: teamErrorBodySchema,
    422: teamErrorBodySchema,
  } as const;

  // Endereço da base → ponto (A214). Só o endereço e o município saem para o serviço.
  app.get(
    '/panel/geocode',
    {
      preHandler: panelAuth,
      schema: {
        querystring: geocodeQuerySchema,
        response: { 200: geocodeResponseSchema, ...panelErrors, 503: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      if (!geocoder) return reply.code(503).send({ code: 'geocoder_unavailable' });
      const area = await loadGeocodeArea(db, identity);
      if (!area) return reply.code(503).send({ code: 'geocoder_unavailable' });
      const query = request.query.q;
      // A cidade vai junto quando o endereço não a traz (o serviço procura no país todo).
      const withCity = query.toLowerCase().includes(area.city.toLowerCase())
        ? query
        : `${query}, ${area.city} - ${area.state}`;
      try {
        return { result: await geocoder.geocode(withCity, area.bounds) };
      } catch (error) {
        request.log.warn({ err: error }, 'geocodificação falhou');
        return reply.code(503).send({ code: 'geocoder_unavailable' });
      }
    },
  );

  app.get(
    '/panel/teams',
    { preHandler: panelAuth, schema: { response: { 200: teamsResponseSchema, ...panelErrors } } },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadTeams(db, identity);
    },
  );

  app.post(
    '/panel/teams',
    {
      preHandler: panelAuth,
      schema: { body: teamCreateBodySchema, response: { 201: teamSummarySchema, ...teamErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await createTeam(db, identity, request.body);
      if ('error' in result) return sendTeamsError(reply, result);
      return reply.code(201).send(result.ok);
    },
  );

  app.patch(
    '/panel/teams/:id',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: teamUpdateBodySchema,
        response: { 200: teamSummarySchema, ...teamErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await updateTeam(db, identity, request.params.id, request.body);
      if ('error' in result) {
        logTeamRefusal(request, result.error);
        return sendTeamsError(reply, result);
      }
      if (result.ok.moved) {
        // A mesma rota edita e move: a troca de secretaria tem ação própria na auditoria.
        request.auditAction = 'team.move';
        request.log.info(
          { teamId: request.params.id, to: result.ok.team.departmentId },
          'equipe mudou de secretaria',
        );
      }
      return result.ok.team;
    },
  );

  app.post(
    '/panel/teams/:id/deactivate',
    {
      preHandler: panelAuth,
      schema: { params: idParamsSchema, response: { 200: teamSummarySchema, ...teamErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await deactivateTeam(db, identity, request.params.id);
      if ('error' in result) {
        logTeamRefusal(request, result.error);
        return sendTeamsError(reply, result);
      }
      // Já desativada: nada mudou, então o modo suporte não audita.
      if (!result.ok.changed) request.auditSkip = true;
      else
        request.log.info({ teamId: request.params.id, kind: 'deactivated' }, 'equipe desativada');
      return result.ok.team;
    },
  );

  app.post(
    '/panel/teams/:id/reactivate',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: teamReactivateBodySchema,
        response: { 200: teamSummarySchema, ...teamErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await reactivateTeam(db, identity, request.params.id, request.body);
      if ('error' in result) return sendTeamsError(reply, result);
      if (!result.ok.changed) request.auditSkip = true;
      else request.log.info({ teamId: request.params.id, kind: 'reactivated' }, 'equipe reativada');
      return result.ok.team;
    },
  );

  app.get(
    '/panel/teams/:id/events',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: teamEventsResponseSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await loadTeamEvents(db, identity, request.params.id);
      if ('error' in result) return sendTeamsError(reply, result);
      return result.ok;
    },
  );

  // Só leitura: o painel mostra a recusa antes de desativar ou mudar a secretaria.
  app.get(
    '/panel/teams/:id/active-work',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: teamActiveWorkResponseSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await loadTeamActiveWork(db, identity, request.params.id);
      if ('error' in result) return sendTeamsError(reply, result);
      return result.ok;
    },
  );

  app.get(
    '/panel/teams/:id/agents',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        response: { 200: agentsResponseSchema, ...panelErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const agents = await loadTeamAgents(db, identity, request.params.id);
      if (!agents) return reply.code(404).send({ code: 'team_not_found' });
      return agents;
    },
  );

  app.post(
    '/panel/teams/:id/agents',
    {
      preHandler: panelAuth,
      schema: {
        params: idParamsSchema,
        body: agentCreateBodySchema,
        response: { 201: agentRowSchema, ...teamErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await addAgent(db, identity, request.params.id, request.body);
      if ('error' in result) return sendTeamsError(reply, result);
      const { agent, invite } = result.ok;
      // Em implantação não há convite: ele sai quando a prefeitura for ativada.
      if (invite) {
        await sendInvite(
          { db, email, links: invites, log: request.log },
          panelDbContext(identity),
          invite,
        );
      }
      // No modo suporte, a auditoria aponta o agente criado ou vinculado, não a equipe da url.
      request.auditTarget = { targetType: 'agent', targetId: agent.userId };
      return reply.code(201).send(agent);
    },
  );

  app.patch(
    '/panel/agents/:userId',
    {
      preHandler: panelAuth,
      schema: {
        params: userParamsSchema,
        body: agentUpdateBodySchema,
        response: { 200: agentRowSchema, ...teamErrors },
      },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      const result = await updateAgent(db, identity, request.params.userId, request.body);
      if ('error' in result) return sendTeamsError(reply, result);
      // No modo suporte, a troca do celular ou do e-mail (que recebem o código) tem ação própria.
      if (request.body.action === 'change_phone') request.auditAction = 'agent.phone_change';
      if (request.body.action === 'change_email') request.auditAction = 'agent.email_change';
      return result.ok;
    },
  );

  app.get(
    '/panel/departments',
    {
      preHandler: panelAuth,
      schema: { response: { 200: departmentsResponseSchema, ...panelErrors } },
    },
    async (request, reply) => {
      const identity = await requirePanelMember(db, request, reply);
      if (!identity) return reply;
      return loadDepartments(db, identity);
    },
  );

  registerAdminRoutes(instance, { db, email, invites });
  registerPanelInviteRoutes(instance, { db, email, invites });
  registerPanelWorkflowRoutes(instance, { db, storage });
  registerPanelFieldRouteRoutes(instance, { db });
  registerPanelUploadRoutes(instance, { db, storage });
}
