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
  requestListResponseSchema,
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
import { createStorage, type Storage } from '../storage/s3.js';
import { testStorageConfig } from '../storage/test-fixtures.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const {
  categories,
  departments,
  occurrenceWorkflows,
  panelNotifications,
  photos,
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
  getObject: async () => ({ bytes: new Uint8Array(1024), contentType: 'image/jpeg' }),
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

/** `photoOnForward`: a transição manual "Encaminhar para Obras" também exige foto (#11). */
async function seedThreeStationTenant({ photoOnForward = false } = {}) {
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
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true, photo: photoOnForward },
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

  it('a fila do posto ordena pela abertura, pelo prazo e pela etapa (#49)', async () => {
    const s = await seedThreeStationTenant();
    const day = 24 * 60 * 60 * 1000;
    const adminHeaders = await panelAuthHeader(appDb.db, await fx.newAdmin(s.tenantId), s.tenantId);
    const open = async (openedDaysAgo: number, dueInDays: number | null) => {
      const occId = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
      await fx.addRequest(s.tenantId, {
        occurrenceId: occId,
        categoryId: s.potholeId,
        citizenId: s.citizenId,
        at: s.point,
        createdAt: new Date(Date.now() - openedDaysAgo * day),
      });
      // Abre a instância do workflow (a fila do posto lê dela).
      await app.inject({
        method: 'GET',
        url: `/panel/occurrences/${occId}/workflow`,
        headers: adminHeaders,
      });
      await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
        tx
          .update(occurrenceWorkflows)
          .set({ stepDueAt: dueInDays === null ? null : new Date(Date.now() + dueInDays * day) })
          .where(eq(occurrenceWorkflows.occurrenceId, occId)),
      );
      return occId;
    };
    const a = await open(3, 1);
    const b = await open(1, 3);
    const c = await open(2, null);
    const headers = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const order = async (query: string) => {
      const res = await app.inject({
        method: 'GET',
        url: `/panel/stations/${s.centralId}/queue${query}`,
        headers,
      });
      expect(res.statusCode).toBe(200);
      return stationQueueResponseSchema.parse(res.json());
    };

    const byOpening = await order('');
    expect(byOpening.items.map((item) => item.occurrenceId)).toEqual([b, c, a]);
    const first = byOpening.items.find((item) => item.occurrenceId === a)!;
    expect(Math.abs(Date.parse(first.openedAt) - (Date.now() - 3 * day))).toBeLessThan(60_000);
    expect((await order('?order=asc')).items.map((item) => item.occurrenceId)).toEqual([a, c, b]);
    // Sem prazo fica no fim nas duas direções.
    expect((await order('?sort=due')).items.map((item) => item.occurrenceId)).toEqual([a, b, c]);
    expect((await order('?sort=due&order=desc')).items.map((item) => item.occurrenceId)).toEqual([
      b,
      a,
      c,
    ]);
    // Todas na mesma etapa: o empate fica com o prazo mais próximo.
    expect((await order('?sort=stage')).items.map((item) => item.occurrenceId)).toEqual([a, b, c]);
    const invalid = await app.inject({
      method: 'GET',
      url: `/panel/stations/${s.centralId}/queue?sort=local`,
      headers,
    });
    expect(invalid.statusCode).toBe(400);
    // A Triagem usa o mesmo prazo (o relógio único do painel) e as mesmas regras.
    const triage = async (query: string) =>
      triageResponseSchema
        .parse(
          (
            await app.inject({ method: 'GET', url: `/panel/triage${query}`, headers: adminHeaders })
          ).json(),
        )
        .items.map((item) => item.occurrenceId);
    expect(await triage('')).toEqual([b, c, a]);
    expect(await triage('?sort=due')).toEqual([a, b, c]);
    expect(await triage('?sort=due&order=desc')).toEqual([b, a, c]);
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

    // 7b. Cidadão contesta -> volta à Vistoria. O histórico marca a contestação (o painel monta o
    // aviso com ela) e o "encaminhada para" não duplica o aviso próprio da contestação (J09).
    const stepNotices = async () =>
      (
        await owner.db
          .select({ id: panelNotifications.id })
          .from(panelNotifications)
          .where(
            and(
              eq(panelNotifications.tenantId, s.tenantId),
              eq(panelNotifications.userId, s.inspectionManagerId),
              eq(panelNotifications.kind, 'workflow_step_entered'),
            ),
          )
      ).length;
    const noticesBefore = await stepNotices();
    const contestRes = await app.inject({
      method: 'POST',
      url: `/citizen/requests/${reqId}/contest`,
      headers: citizenHeaders,
      payload: { clientActionId: randomUUID(), comment: 'Continua afundando.', photoKeys: [] },
    });
    expect(contestRes.statusCode).toBe(200);
    const contestedWf = occurrenceWorkflowSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/panel/occurrences/${occId}/workflow`,
          headers: inspHeaders,
        })
      ).json(),
    );
    expect(contestedWf.currentStep.key).toBe('vistoria');
    expect(contestedWf.history.at(-1)).toMatchObject({ trigger: 'citizen_contest' });
    expect(contestedWf.history.find((e) => e.trigger === 'manual')).toBeDefined();
    expect(await stepNotices()).toBe(noticesBefore);

    const reapprove = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occId}/workflow/transitions`,
      headers: inspHeaders,
      payload: { transition: 'aprovar_vistoria' },
    });
    expect(reapprove.statusCode).toBe(200);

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

describe('selo de risco (#11)', () => {
  it('a ocorrência tem risco se algum relato não cancelado indicou; a lista é por relato', async () => {
    const s = await seedThreeStationTenant();
    const adminId = await fx.newAdmin(s.tenantId);
    const headers = await panelAuthHeader(appDb.db, adminId, s.tenantId);
    const get = (url: string) => app.inject({ method: 'GET', url, headers });
    const risky = [
      { questionId: randomUUID(), text: 'No meio da pista?', risk: true, answer: true },
      { questionId: randomUUID(), text: 'Tem sinalização?', risk: false, answer: false },
    ];
    const calm = [
      { questionId: risky[0]!.questionId, text: 'No meio da pista?', risk: true, answer: false },
      { questionId: risky[1]!.questionId, text: 'Tem sinalização?', risk: false, answer: true },
    ];

    async function occurrenceWith(
      reports: { answers?: typeof risky | null; cancelled?: boolean }[],
    ) {
      const occurrenceId = await fx.addOccurrence(s.tenantId, {
        categoryId: s.potholeId,
        at: s.point,
      });
      const requestIds: string[] = [];
      for (const [index, report] of reports.entries()) {
        const created = await fx.addRequest(s.tenantId, {
          occurrenceId,
          categoryId: s.potholeId,
          citizenId: s.citizenId,
          at: s.point,
          status: report.cancelled ? 'cancelled' : 'open',
          createdAt: new Date(Date.now() - (10 - index) * 60_000),
          ...(report.answers !== undefined ? { answers: report.answers } : {}),
        });
        requestIds.push(created.id);
      }
      // Abre a instância do workflow (a fila do posto lê dela).
      await get(`/panel/occurrences/${occurrenceId}/workflow`);
      return { occurrenceId, requestIds };
    }

    // Dois relatos: um calmo e um com risco (OR = risco).
    const mixed = await occurrenceWith([{ answers: calm }, { answers: risky }]);
    // Só relatos sem risco, inclusive de app antigo (sem respostas).
    const quiet = await occurrenceWith([{ answers: calm }, { answers: null }, {}]);
    // O único relato com risco foi cancelado: não conta.
    const cancelled = await occurrenceWith([
      { answers: calm },
      { answers: risky, cancelled: true },
    ]);
    const expected = new Map([
      [mixed.occurrenceId, true],
      [quiet.occurrenceId, false],
      [cancelled.occurrenceId, false],
    ]);
    const pick = <T extends { occurrenceId?: string; id?: string; hasRisk: boolean }>(items: T[]) =>
      new Map(
        items
          .map((item) => [item.occurrenceId ?? item.id!, item.hasRisk] as const)
          .filter(([id]) => expected.has(id)),
      );

    const triage = triageResponseSchema.parse((await get('/panel/triage')).json());
    expect(pick(triage.items)).toEqual(expected);

    const map = occurrenceMapResponseSchema.parse(
      (await get('/panel/occurrences?days=all')).json(),
    );
    expect(pick(map.items)).toEqual(expected);

    const queue = stationQueueResponseSchema.parse(
      (await get(`/panel/stations/${s.centralId}/queue`)).json(),
    );
    expect(pick(queue.items)).toEqual(expected);

    // "Todas": uma linha por relato, cada uma com o próprio risco.
    const list = requestListResponseSchema.parse((await get('/panel/requests?days=all')).json());
    const byRequest = new Map(list.items.map((row) => [row.requestId, row.hasRisk]));
    expect(mixed.requestIds.map((id) => byRequest.get(id))).toEqual([false, true]);
    expect(cancelled.requestIds.map((id) => byRequest.get(id))).toEqual([false, true]);

    // Detalhe: as respostas de cada relato (o cancelado fica de fora dos relatos).
    const detail = await get(`/panel/occurrences/${quiet.occurrenceId}`);
    expect(detail.statusCode, detail.body).toBe(200);
    // Cada relato diz se indicou risco (o "Sim" numa pergunta de risco, aqui só no "mixed").
    const mixedDetail = await get(`/panel/occurrences/${mixed.occurrenceId}`);
    expect(
      (mixedDetail.json() as { requests: { hasRisk: boolean }[] }).requests.map((r) => r.hasRisk),
    ).toEqual([false, true]);
    // As respostas antigas (#11) aparecem no formato novo: pergunta de sim/não.
    expect(
      (detail.json() as { requests: { answers: unknown }[] }).requests.map((r) => r.answers),
    ).toEqual([
      calm.map((item) => ({
        label: item.text,
        type: 'yes_no',
        display: item.answer ? 'Sim' : 'Não',
        risk: item.risk && item.answer,
      })),
      [],
      [],
    ]);
  });
});

describe('foto em transição do painel (#11)', () => {
  const realStorage = createStorage(testStorageConfig);
  let photoApp: Awaited<ReturnType<typeof buildApp>>;

  beforeAll(async () => {
    photoApp = await buildApp({
      database: appDb.db,
      storage: realStorage,
      auth: testAuthOptions,
    });
  });

  afterAll(async () => {
    await photoApp.close();
  });

  /** Pede a URL ao painel e sobe a foto de verdade no MinIO; `skipPut` só pede a chave. */
  async function uploadPhoto(headers: Record<string, string>, { skipPut = false } = {}) {
    const res = await photoApp.inject({ method: 'POST', url: '/panel/uploads', headers });
    expect(res.statusCode, res.body).toBe(200);
    const {
      key,
      url,
      headers: putHeaders,
    } = res.json() as {
      key: string;
      url: string;
      headers: Record<string, string>;
    };
    if (!skipPut) {
      const put = await fetch(url, {
        method: 'PUT',
        headers: putHeaders,
        body: new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2]),
      });
      expect(put.ok).toBe(true);
    }
    return { key, url };
  }

  it('o upload do painel devolve um PUT de 600 s no prefixo da prefeitura e exige o painel', async () => {
    const s = await seedThreeStationTenant();
    const headers = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const { key, url } = await uploadPhoto(headers, { skipPut: true });
    expect(key.startsWith(`tenants/${s.tenantId}/transitions/`)).toBe(true);
    expect(new URL(url).searchParams.get('X-Amz-Expires')).toBe('600');

    // Cidadão e agente (app) não pedem upload do painel.
    for (const userId of [s.citizenId, s.agentId]) {
      const res = await photoApp.inject({
        method: 'POST',
        url: '/panel/uploads',
        headers: { ...(await appAuthHeader(appDb.db, userId)), 'x-tenant-id': s.tenantId },
      });
      expect([401, 403]).toContain(res.statusCode);
    }
  });

  it('transição que exige foto: sem foto, de outra prefeitura ou inexistente é recusada; com foto, grava e mostra no histórico', async () => {
    const s = await seedThreeStationTenant({ photoOnForward: true });
    const other = await seedThreeStationTenant();
    const occId = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
    await fx.addRequest(s.tenantId, {
      occurrenceId: occId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: s.point,
    });
    const headers = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const transition = (photoKeys?: string[]) =>
      photoApp.inject({
        method: 'POST',
        url: `/panel/occurrences/${occId}/workflow/transitions`,
        headers,
        payload: { transition: 'encaminhar_obras', comment: 'Vistoria feita', photoKeys },
      });

    const missing = await transition();
    expect(missing.statusCode).toBe(422);
    expect(missing.json()).toEqual({ code: 'photo_required' });

    const foreign = await uploadPhoto(
      await panelAuthHeader(appDb.db, other.centralManagerId, other.tenantId),
    );
    expect((await transition([foreign.key])).json()).toEqual({ code: 'photo_not_found' });

    const notUploaded = await uploadPhoto(headers, { skipPut: true });
    expect((await transition([notUploaded.key])).json()).toEqual({ code: 'photo_not_found' });

    const made = await uploadPhoto(headers);
    const ok = await transition([made.key, made.key]);
    expect(ok.statusCode, ok.body).toBe(200);

    const saved = await owner.db
      .select({ purpose: photos.purpose, stepEventId: photos.stepEventId, review: photos.review })
      .from(photos)
      .where(eq(photos.storageKey, made.key));
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({ purpose: 'transition', review: null });
    expect(saved[0]!.stepEventId).not.toBeNull();

    const workflow = occurrenceWorkflowSchema.parse(
      (
        await photoApp.inject({
          method: 'GET',
          url: `/panel/occurrences/${occId}/workflow`,
          headers,
        })
      ).json(),
    );
    const event = workflow.history.find((item) => item.transitionKey === 'encaminhar_obras')!;
    expect(event.photoUrls).toHaveLength(1);
    expect(new URL(event.photoUrls[0]!).pathname).toContain(made.key);
    // Os outros eventos não têm foto.
    expect(workflow.history.filter((item) => item.photoUrls.length > 0)).toHaveLength(1);
  });

  it('gestor sem secretaria não pede upload', async () => {
    const s = await seedThreeStationTenant();
    const lonely = await fx.newManager(s.tenantId, []);
    const res = await photoApp.inject({
      method: 'POST',
      url: '/panel/uploads',
      headers: await panelAuthHeader(appDb.db, lonely, s.tenantId),
    });
    expect(res.statusCode).toBe(403);
  });

  it('chave reaproveitada, formato inválido, sem storage e storage fora do ar', async () => {
    const s = await seedThreeStationTenant({ photoOnForward: true });
    const newOccurrence = async () => {
      const id = await fx.addOccurrence(s.tenantId, { categoryId: s.potholeId, at: s.point });
      await fx.addRequest(s.tenantId, {
        occurrenceId: id,
        categoryId: s.potholeId,
        citizenId: s.citizenId,
        at: s.point,
      });
      return id;
    };
    const headers = await panelAuthHeader(appDb.db, s.centralManagerId, s.tenantId);
    const transition = (target: typeof photoApp, occId: string, photoKeys: string[]) =>
      target.inject({
        method: 'POST',
        url: `/panel/occurrences/${occId}/workflow/transitions`,
        headers,
        payload: { transition: 'encaminhar_obras', comment: 'Vistoria', photoKeys },
      });

    const made = await uploadPhoto(headers);
    const first = await newOccurrence();
    expect((await transition(photoApp, first, [made.key])).statusCode).toBe(200);
    // A mesma foto em outra ocorrência é recusada.
    const second = await newOccurrence();
    const reused = await transition(photoApp, second, [made.key]);
    expect(reused.statusCode).toBe(422);
    expect(reused.json()).toEqual({ code: 'photo_not_found' });

    // Chave fora do formato, mesmo com o prefixo da prefeitura.
    const bad = await transition(photoApp, second, [`tenants/${s.tenantId}/transitions/x.jpg`]);
    expect(bad.json()).toEqual({ code: 'photo_not_found' });

    const fresh = await uploadPhoto(headers);
    const noStorage = await buildApp({ database: appDb.db, auth: testAuthOptions });
    const broken = await buildApp({
      database: appDb.db,
      auth: testAuthOptions,
      storage: {
        ...realStorage,
        head: async () => {
          throw new Error('storage fora do ar');
        },
      },
    });
    try {
      const without = await transition(noStorage, second, [fresh.key]);
      expect(without.statusCode).toBe(503);
      expect(without.json()).toEqual({ code: 'storage_not_configured' });
      const down = await transition(broken, second, [fresh.key]);
      expect(down.statusCode).toBe(503);
      expect(down.json()).toEqual({ code: 'storage_unavailable' });
    } finally {
      await noStorage.close();
      await broken.close();
    }
    // Nada foi gravado pelas tentativas recusadas.
    const savedFresh = await owner.db
      .select({ id: photos.id })
      .from(photos)
      .where(eq(photos.storageKey, fresh.key));
    expect(savedFresh).toEqual([]);
  });
});
