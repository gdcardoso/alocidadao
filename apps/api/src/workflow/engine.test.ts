import { randomInt, randomUUID } from 'node:crypto';
import {
  createDatabase,
  processWorkflowAutoTransitions,
  schema,
  withContext,
} from '@alocidadao/db';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  occurrenceMapResponseSchema,
  occurrenceSummarySchema,
  occurrenceWorkflowSchema,
  panelWorkflowReadOnlySchema,
  categoryOptionsResponseSchema,
  reclassifyResponseSchema,
  requestDetailSchema,
  stationQueueResponseSchema,
  triageResponseSchema,
  workflowTransitionResponseSchema,
  type ConnectionContext,
} from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { addDays, todayInSaoPaulo } from '../panel/occurrences.js';
import { panelAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { appAuthHeader, testAuthOptions } from '../test/session.js';
import type { Storage } from '../storage/s3.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const {
  categories,
  departments,
  occurrenceWorkflows,
  workOrders,
  workflowSteps,
  workflowTransitions,
  workflowVersions,
  workflows,
} = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);
const storage: Storage = {
  presignUpload: async (key) => ({ url: `https://storage.test/${key}`, headers: {} }),
  presignGet: async (key) => `https://storage.test/${key}`,
  head: async () => ({ bytes: 1024, contentType: 'image/jpeg' }),
};

const connection: ConnectionContext = {
  networkType: 'wifi',
  cellularGeneration: null,
  apiLatencyMs: 50,
  uploadDurationMs: null,
  sentOffline: false,
};

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, storage, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

async function seedThreeStationTenant() {
  const seed = await fx.seedPanelTenant();
  const { tenantId, worksId, potholeId, lampId, citizenId } = seed;

  const lat = -(randomInt(10, 25) + Math.random());
  const lng = -(randomInt(43, 52) + Math.random());
  await owner.db.execute(sql`
    update tenants
    set boundary = ST_Multi(ST_MakeEnvelope(${lng - 0.01}, ${lat - 0.01}, ${lng + 0.01}, ${lat + 0.01}, 4326))
    where id = ${tenantId}
  `);

  const centralId = await withContext(owner.db, { tenantId }, async (tx) => {
    const [central] = await tx
      .insert(departments)
      .values({ tenantId, name: 'Central 156', kind: 'central' })
      .returning();
    return central!.id;
  });

  const inspectionId = await withContext(owner.db, { tenantId }, async (tx) => {
    const [insp] = await tx
      .insert(departments)
      .values({ tenantId, name: 'Vistoria Técnica', kind: 'regular' })
      .returning();
    return insp!.id;
  });

  const adminId = await fx.newAdmin(tenantId);
  const centralManagerId = await fx.newManager(tenantId, [centralId]);
  const worksManagerId = await fx.newManager(tenantId, [worksId]);
  const inspectionManagerId = await fx.newManager(tenantId, [inspectionId]);
  const worksTeamId = await fx.addTeam(tenantId, { departmentId: worksId, name: 'Equipe Asfalto' });
  const agentId = await fx.addAgent(tenantId, worksTeamId, 'active');

  // Cria workflow de 3 postos: Central -> Obras (visível) -> Campo Obras -> Vistoria -> Confirmação -> Concluída
  const { workflowId, versionId } = await withContext(owner.db, { tenantId }, async (tx) => {
    const [wf] = await tx
      .insert(workflows)
      .values({
        tenantId,
        name: 'Fluxo Buraco 3 Postos',
        isDefault: false,
      })
      .returning();
    const [ver] = await tx
      .insert(workflowVersions)
      .values({
        tenantId,
        workflowId: wf!.id,
        versionNumber: 1,
        status: 'draft',
      })
      .returning();

    const insertedSteps = await tx
      .insert(workflowSteps)
      .values([
        {
          tenantId,
          versionId: ver!.id,
          key: 'triagem_central',
          name: 'Triagem na Central',
          stepType: 'review',
          departmentId: centralId,
          publicStatus: 'open',
          slaDays: 2,
          isInitial: true,
          visibleToCitizen: false,
          sortOrder: 0,
        },
        {
          tenantId,
          versionId: ver!.id,
          key: 'parecer_obras',
          name: 'Parecer de Obras',
          stepType: 'review',
          departmentId: worksId,
          publicStatus: 'open',
          slaDays: 3,
          isInitial: false,
          visibleToCitizen: true,
          sortOrder: 1,
        },
        {
          tenantId,
          versionId: ver!.id,
          key: 'execucao_obras',
          name: 'Execução em Campo',
          stepType: 'field',
          departmentId: worksId,
          publicStatus: 'in_progress',
          slaDays: 5,
          isInitial: false,
          visibleToCitizen: false,
          sortOrder: 2,
        },
        {
          tenantId,
          versionId: ver!.id,
          key: 'vistoria',
          name: 'Vistoria Pós-Obra',
          stepType: 'review',
          departmentId: inspectionId,
          publicStatus: 'in_progress',
          slaDays: 2,
          isInitial: false,
          visibleToCitizen: false,
          sortOrder: 3,
        },
        {
          tenantId,
          versionId: ver!.id,
          key: 'confirmacao',
          name: 'Confirmação do Cidadão',
          stepType: 'citizen',
          departmentId: null,
          publicStatus: 'awaiting_confirmation',
          slaDays: 7,
          isInitial: false,
          visibleToCitizen: false,
          sortOrder: 4,
        },
        {
          tenantId,
          versionId: ver!.id,
          key: 'concluida',
          name: 'Concluída',
          stepType: 'final',
          departmentId: null,
          publicStatus: 'completed',
          slaDays: null,
          isInitial: false,
          visibleToCitizen: false,
          sortOrder: 5,
        },
        {
          tenantId,
          versionId: ver!.id,
          key: 'recusada',
          name: 'Recusada',
          stepType: 'final',
          departmentId: null,
          publicStatus: 'rejected',
          slaDays: null,
          isInitial: false,
          visibleToCitizen: false,
          sortOrder: 6,
        },
      ])
      .returning();

    const stepId = new Map(insertedSteps.map((s) => [s.key, s.id]));
    await tx.insert(workflowTransitions).values([
      {
        tenantId,
        versionId: ver!.id,
        key: 'encaminhar_obras',
        label: 'Encaminhar para Obras',
        fromStepId: stepId.get('triagem_central')!,
        toStepId: stepId.get('parecer_obras')!,
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
        visibleToCitizen: false,
        sortOrder: 0,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'recusar',
        label: 'Recusar',
        fromStepId: stepId.get('triagem_central')!,
        toStepId: stepId.get('recusada')!,
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
        visibleToCitizen: false,
        sortOrder: 1,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'enviar_campo',
        label: 'Enviar para campo',
        fromStepId: stepId.get('parecer_obras')!,
        toStepId: stepId.get('execucao_obras')!,
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, team: true, dueDate: true },
        visibleToCitizen: false,
        sortOrder: 0,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'campo_concluiu',
        label: 'Campo concluiu',
        fromStepId: stepId.get('execucao_obras')!,
        toStepId: stepId.get('vistoria')!,
        trigger: 'field_complete',
        allowedActors: ['field_agent'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        sortOrder: 0,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'pedir_retrabalho',
        label: 'Devolver para campo',
        fromStepId: stepId.get('vistoria')!,
        toStepId: stepId.get('execucao_obras')!,
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: {
          ...EMPTY_TRANSITION_REQUIREMENTS,
          comment: true,
          team: true,
          dueDate: true,
        },
        visibleToCitizen: false,
        sortOrder: 0,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'aprovar_vistoria',
        label: 'Aprovar e enviar ao cidadão',
        fromStepId: stepId.get('vistoria')!,
        toStepId: stepId.get('confirmacao')!,
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        sortOrder: 1,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'confirmar',
        label: 'Confirmar conclusão',
        fromStepId: stepId.get('confirmacao')!,
        toStepId: stepId.get('concluida')!,
        trigger: 'citizen_confirm',
        allowedActors: ['citizen'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        sortOrder: 0,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'contestar',
        label: 'Contestar',
        fromStepId: stepId.get('confirmacao')!,
        toStepId: stepId.get('vistoria')!,
        trigger: 'citizen_contest',
        allowedActors: ['citizen'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        sortOrder: 1,
      },
      {
        tenantId,
        versionId: ver!.id,
        key: 'auto_concluir',
        label: 'Concluir por prazo',
        fromStepId: stepId.get('confirmacao')!,
        toStepId: stepId.get('concluida')!,
        trigger: 'auto_timeout',
        allowedActors: ['system'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: 7,
        sortOrder: 2,
      },
    ]);

    await tx
      .update(workflowVersions)
      .set({ status: 'published', publishedAt: new Date() })
      .where(eq(workflowVersions.id, ver!.id));

    await tx
      .update(categories)
      .set({ workflowId: wf!.id })
      .where(and(eq(categories.tenantId, tenantId), eq(categories.id, potholeId)));

    return { workflowId: wf!.id, versionId: ver!.id };
  });

  return {
    tenantId,
    centralId,
    worksId,
    inspectionId,
    potholeId,
    lampId,
    citizenId,
    adminId,
    centralManagerId,
    worksManagerId,
    inspectionManagerId,
    worksTeamId,
    agentId,
    workflowId,
    versionId,
    point: { lat, lng },
  };
}

describe('relógio único do painel', () => {
  it('triagem, mapa, resumo e fila usam o prazo da etapa; no campo, a data combinada', async () => {
    const s = await seedThreeStationTenant();
    const occId = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
    await fx.addRequest(s.tenantId, {
      occurrenceId: occId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: s.point,
    });
    const adminId = await fx.newAdmin(s.tenantId);
    const adminHeaders = await panelAuthHeader(appDb.db, adminId, s.tenantId);
    const worksHeaders = await panelAuthHeader(appDb.db, s.worksManagerId, s.tenantId);
    const centralHeaders = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const get = (url: string) => app.inject({ method: 'GET', url, headers: adminHeaders });

    // A etapa de triagem venceu há 2 dias.
    const wf = occurrenceWorkflowSchema.parse(
      (await get(`/panel/occurrences/${occId}/workflow`)).json(),
    );
    const twoDaysAgo = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000);
    await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx
        .update(occurrenceWorkflows)
        .set({ stepDueAt: twoDaysAgo })
        .where(eq(occurrenceWorkflows.id, wf.instanceId)),
    );

    const triageRow = triageResponseSchema
      .parse((await get('/panel/triage')).json())
      .items.find((row) => row.occurrenceId === occId);
    expect(triageRow?.dueAt).toBe(twoDaysAgo.toISOString());
    const point = occurrenceMapResponseSchema
      .parse((await get('/panel/occurrences?days=all')).json())
      .items.find((item) => item.id === occId);
    expect(point?.deadlineStatus).toBe('overdue');
    expect(point?.dueAt).toBe(twoDaysAgo.toISOString());
    const summary = occurrenceSummarySchema.parse(
      (await get('/panel/occurrences/summary?days=all')).json(),
    );
    expect(summary.overdue).toBe(1);
    // O filtro de prazo inclui a triagem.
    const overdue = occurrenceMapResponseSchema.parse(
      (await get('/panel/occurrences?days=all&status=open&deadline=overdue')).json(),
    );
    expect(overdue.items.map((item) => item.id)).toEqual([occId]);

    // Encaminha para Obras e de lá para o campo com a data combinada: ela vira o prazo da etapa.
    await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: centralHeaders,
      payload: { transition: 'encaminhar_obras', comment: 'Para Obras' },
    });
    // A data padrão ao atribuir vem do prazo da etapa de campo (execução: 5 dias).
    const teams = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${occId}/teams`,
      headers: worksHeaders,
    });
    expect(teams.json().defaultDueDate).toBe(addDays(todayInSaoPaulo(), 5));

    const dueDate = addDays(todayInSaoPaulo(), 4);
    const toField = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: worksHeaders,
      payload: { transition: 'enviar_campo', teamId: s.worksTeamId, dueDate },
    });
    expect(toField.statusCode).toBe(200);
    const agreed = new Date(`${dueDate}T23:59:59-03:00`).toISOString();

    const fieldWf = occurrenceWorkflowSchema.parse(
      (await get(`/panel/occurrences/${occId}/workflow`)).json(),
    );
    expect(fieldWf.stepDueAt).toBe(agreed);
    const fieldPoint = occurrenceMapResponseSchema
      .parse((await get('/panel/occurrences?days=all')).json())
      .items.find((item) => item.id === occId);
    expect(fieldPoint?.dueAt).toBe(agreed);
    const queue = stationQueueResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/panel/stations/${s.worksId}/queue`,
          headers: worksHeaders,
        })
      ).json(),
    );
    expect(queue.items.find((item) => item.occurrenceId === occId)?.stepDueAt).toBe(agreed);
  });
});

describe('motor de workflow de postos', () => {
  it('a transition to the field with a deactivated team is 422 team_not_eligible (#23)', async () => {
    const s = await seedThreeStationTenant();
    const occId = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
    await fx.addRequest(s.tenantId, {
      occurrenceId: occId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: s.point,
    });
    const centralHeaders = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const worksHeaders = await panelAuthHeader(appDb.db, s.worksManagerId, s.tenantId);
    const transition = (headers: Record<string, string>, payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `/panel/occurrences/${occId}/workflow/transitions`,
        headers,
        payload,
      });

    expect(
      (await transition(centralHeaders, { transition: 'encaminhar_obras', comment: 'Para Obras' }))
        .statusCode,
    ).toBe(200);
    await fx.deactivateTeam(s.tenantId, s.worksTeamId);
    const toField = await transition(worksHeaders, {
      transition: 'enviar_campo',
      teamId: s.worksTeamId,
      dueDate: addDays(todayInSaoPaulo(), 4),
    });
    expect(toField.statusCode).toBe(422);
    expect(toField.json()).toEqual({ code: 'team_not_eligible' });
    const orders = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx.select().from(workOrders).where(eq(workOrders.occurrenceId, occId)),
    );
    expect(orders).toHaveLength(0);
  });

  it('runs a 3-station occurrence end-to-end with loop, station queue and visible_to_citizen privacy', async () => {
    const s = await seedThreeStationTenant();
    const occId = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
    const { id: reqId } = await fx.addRequest(s.tenantId, {
      occurrenceId: occId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: s.point,
      description: 'Buraco grande na avenida',
    });

    const centralHeaders = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const worksHeaders = await panelAuthHeader(appDb.db, s.worksManagerId, s.tenantId);
    const inspHeaders = await panelAuthHeader(appDb.db, s.inspectionManagerId, s.tenantId);
    const agentHeaders = {
      ...(await appAuthHeader(appDb.db, s.agentId)),
      'x-tenant-id': s.tenantId,
    };
    const citizenHeaders = await appAuthHeader(appDb.db, s.citizenId);

    // 1. Ocorrência inicia na Triagem da Central
    const wfRes = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${occId}/workflow`,
      headers: centralHeaders,
    });
    expect(wfRes.statusCode).toBe(200);
    const initialWf = occurrenceWorkflowSchema.parse(wfRes.json());
    expect(initialWf.currentStep.key).toBe('triagem_central');
    expect(initialWf.currentStep.departmentId).toBe(s.centralId);
    expect(initialWf.availableTransitions.map((t) => t.key)).toEqual([
      'encaminhar_obras',
      'recusar',
    ]);
    // O status público do destino marca a recusa para o painel (diálogo com motivo público).
    expect(initialWf.availableTransitions.map((t) => t.toPublicStatus)).toEqual([
      expect.not.stringMatching(/^rejected$/),
      'rejected',
    ]);

    // Exige comentário obrigatório na transição encaminhar_obras
    const missingComment = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: centralHeaders,
      payload: { transition: 'encaminhar_obras' },
    });
    expect(missingComment.statusCode).toBe(422);
    expect(missingComment.json()).toEqual({ code: 'comment_required' });

    // Gestor de Obras ainda não pode agir na etapa da Central
    const wrongStation = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: worksHeaders,
      payload: { transition: 'encaminhar_obras', comment: 'Tentativa fora do posto' },
    });
    expect(wrongStation.statusCode).toBe(403);

    // 2. Central encaminha para Parecer de Obras
    const toWorks = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: centralHeaders,
      payload: { transition: 'encaminhar_obras', comment: 'Comentário interno sigiloso' },
    });
    expect(toWorks.statusCode).toBe(200);
    expect(workflowTransitionResponseSchema.parse(toWorks.json()).currentStepKey).toBe(
      'parecer_obras',
    );

    // Fila do posto Obras lista a ocorrência; Central não lista mais
    const worksQueue = await app.inject({
      method: 'GET',
      url: `/panel/stations/${s.worksId}/queue`,
      headers: worksHeaders,
    });
    expect(worksQueue.statusCode).toBe(200);
    const parsedQueue = stationQueueResponseSchema.parse(worksQueue.json());
    expect(parsedQueue.items.map((item) => item.occurrenceId)).toEqual([occId]);

    // 3. Obras envia para Execução em Campo (criando OS)
    const dueDate = addDays(todayInSaoPaulo(), 4);
    const toField = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: worksHeaders,
      payload: { transition: 'enviar_campo', teamId: s.worksTeamId, dueDate },
    });
    expect(toField.statusCode).toBe(200);
    const fieldResult = workflowTransitionResponseSchema.parse(toField.json());
    expect(fieldResult.currentStepKey).toBe('execucao_obras');
    expect(fieldResult.workOrderId).not.toBeNull();

    // 4. Agente inicia e conclui a atividade -> hook automático move para Vistoria
    const startRes = await app.inject({
      method: 'POST',
      url: `/agent/work-orders/${fieldResult.workOrderId}/actions`,
      headers: agentHeaders,
      payload: {
        action: 'start',
        clientActionId: randomUUID(),
        occurredAt: new Date().toISOString(),
        photoKeys: [],
        connection,
      },
    });
    expect(startRes.statusCode).toBe(200);

    const completeRes = await app.inject({
      method: 'POST',
      url: `/agent/work-orders/${fieldResult.workOrderId}/actions`,
      headers: agentHeaders,
      payload: {
        action: 'complete',
        clientActionId: randomUUID(),
        occurredAt: new Date().toISOString(),
        photoKeys: [`${s.tenantId}/completion-${randomUUID()}.jpg`],
        connection,
        note: 'Tapa-buraco feito',
      },
    });
    expect(completeRes.statusCode).toBe(200);

    const inInspection = occurrenceWorkflowSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/panel/occurrences/${occId}/workflow`,
          headers: inspHeaders,
        })
      ).json(),
    );
    expect(inInspection.currentStep.key).toBe('vistoria');
    expect(inInspection.currentStep.departmentId).toBe(s.inspectionId);

    // 5. Loop: Vistoria devolve para campo (criando nova OS)
    const rework = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: inspHeaders,
      payload: {
        transition: 'pedir_retrabalho',
        comment: 'Refazer acabamento',
        teamId: s.worksTeamId,
        dueDate,
      },
    });
    expect(rework.statusCode).toBe(200);
    const secondWoId = workflowTransitionResponseSchema.parse(rework.json()).workOrderId!;

    // Agente conclui segunda OS -> volta para Vistoria
    await app.inject({
      method: 'POST',
      url: `/agent/work-orders/${secondWoId}/actions`,
      headers: agentHeaders,
      payload: {
        action: 'start',
        clientActionId: randomUUID(),
        occurredAt: new Date().toISOString(),
        photoKeys: [],
        connection,
      },
    });
    await app.inject({
      method: 'POST',
      url: `/agent/work-orders/${secondWoId}/actions`,
      headers: agentHeaders,
      payload: {
        action: 'complete',
        clientActionId: randomUUID(),
        occurredAt: new Date().toISOString(),
        photoKeys: [`${s.tenantId}/completion-${randomUUID()}.jpg`],
        connection,
        note: 'Acabamento refeito',
      },
    });

    // 6. Vistoria aprova e envia para Confirmação do Cidadão
    const approve = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: inspHeaders,
      payload: { transition: 'aprovar_vistoria' },
    });
    expect(approve.statusCode).toBe(200);
    expect(workflowTransitionResponseSchema.parse(approve.json()).currentStepKey).toBe(
      'confirmacao',
    );

    // 7. Privacidade do cidadão: só vê posto da etapa visible_to_citizen=true, sem comentário interno
    const detailRes = await app.inject({
      method: 'GET',
      url: `/citizen/requests/${reqId}`,
      headers: citizenHeaders,
    });
    expect(detailRes.statusCode).toBe(200);
    const detail = requestDetailSchema.parse(detailRes.json());
    const stationEntries = detail.timeline.filter((item) => item.stationName);
    expect(stationEntries.map((item) => item.stationName)).toEqual(['Obras']);
    expect(JSON.stringify(detail)).not.toContain('Comentário interno sigiloso');
    expect(JSON.stringify(detail)).not.toContain('Vistoria Técnica');

    // 8. Cidadão confirma -> workflow encerra na etapa final concluida
    const confirmRes = await app.inject({
      method: 'POST',
      url: `/citizen/requests/${reqId}/confirm`,
      headers: citizenHeaders,
      payload: { clientActionId: randomUUID() },
    });
    expect(confirmRes.statusCode).toBe(200);

    const finalWf = occurrenceWorkflowSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/panel/occurrences/${occId}/workflow`,
          headers: await panelAuthHeader(appDb.db, s.adminId, s.tenantId),
        })
      ).json(),
    );
    expect(finalWf.currentStep.key).toBe('concluida');
    expect(finalWf.closedAt).not.toBeNull();
    expect(finalWf.availableTransitions).toEqual([]);

    // Leitura do desenho do workflow no painel
    const diagramRes = await app.inject({
      method: 'GET',
      url: `/panel/workflows/${s.workflowId}`,
      headers: worksHeaders,
    });
    expect(diagramRes.statusCode).toBe(200);
    const diagram = panelWorkflowReadOnlySchema.parse(diagramRes.json());
    expect(diagram.steps).toHaveLength(7);
  });

  it('reclassifying across workflows cancels active work order and starts new workflow', async () => {
    const s = await seedThreeStationTenant();
    const occId = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: s.point,
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId: occId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: s.point,
    });

    const adminHeaders = await panelAuthHeader(appDb.db, s.adminId, s.tenantId);
    // Move Central -> Obras -> Campo (cria OS ativa)
    await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: adminHeaders,
      payload: { transition: 'encaminhar_obras', comment: 'Encaminhado' },
    });
    const toField = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: adminHeaders,
      payload: {
        transition: 'enviar_campo',
        teamId: s.worksTeamId,
        dueDate: addDays(todayInSaoPaulo(), 2),
      },
    });
    const woId = workflowTransitionResponseSchema.parse(toField.json()).workOrderId!;

    // As opções do Reclassificar dizem o fluxo de cada categoria: Buraco segue o de 3 postos,
    // Poste apagado o padrão; é isso que o diálogo compara para avisar o efeito.
    const options = categoryOptionsResponseSchema.parse(
      (
        await app.inject({ method: 'GET', url: '/panel/category-options', headers: adminHeaders })
      ).json(),
    ).items;
    const pothole = options.find((o) => o.id === s.potholeId)!;
    const lamp = options.find((o) => o.id === s.lampId)!;
    expect(pothole.workflowId).toBe(s.workflowId);
    expect(lamp.workflowId).not.toBeNull();
    expect(lamp.workflowId).not.toBe(s.workflowId);

    // Reclassifica de Buraco (workflow 3 postos) para Poste apagado (fluxo padrão)
    const reclassRes = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/reclassify`,
      headers: adminHeaders,
      payload: { categoryId: s.lampId, reason: 'Na verdade é iluminação pública' },
    });
    expect(reclassRes.statusCode).toBe(200);
    const reclass = reclassifyResponseSchema.parse(reclassRes.json());
    expect(reclass.workflowChanged).toBe(true);
    expect(reclass.currentStepName).toBe('Triagem');

    const [wo] = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx.select().from(workOrders).where(eq(workOrders.id, woId)),
    );
    expect(wo!.status).toBe('cancelled');
  });

  it('processWorkflowAutoTransitions advances overdue auto_timeout instances', async () => {
    const s = await seedThreeStationTenant();
    const occId = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
    await fx.addRequest(s.tenantId, {
      occurrenceId: occId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: s.point,
    });

    const adminHeaders = await panelAuthHeader(appDb.db, s.adminId, s.tenantId);
    const wf = occurrenceWorkflowSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/panel/occurrences/${occId}/workflow`,
          headers: adminHeaders,
        })
      ).json(),
    );
    const [confirmStep] = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx
        .select()
        .from(workflowSteps)
        .where(and(eq(workflowSteps.versionId, s.versionId), eq(workflowSteps.key, 'confirmacao'))),
    );
    const tenDaysAgo = new Date(Date.now() - 10 * 24 * 60 * 60 * 1000);
    await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx
        .update(occurrenceWorkflows)
        .set({
          currentStepId: confirmStep!.id,
          currentDepartmentId: null,
          enteredAt: tenDaysAgo,
        })
        .where(eq(occurrenceWorkflows.id, wf.instanceId)),
    );

    const moved = await processWorkflowAutoTransitions(owner.db);
    expect(moved).toBeGreaterThanOrEqual(1);

    const after = occurrenceWorkflowSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/panel/occurrences/${occId}/workflow`,
          headers: adminHeaders,
        })
      ).json(),
    );
    expect(after.currentStep.key).toBe('concluida');
    expect(after.closedAt).not.toBeNull();
  });
});
