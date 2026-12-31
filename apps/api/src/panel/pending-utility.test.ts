import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  occurrenceDetailSchema,
  occurrenceMapResponseSchema,
  occurrenceSummarySchema,
  occurrenceWorkflowSchema,
  panelCountsSchema,
  triageResponseSchema,
  utilityPendingResponseSchema,
  workflowTransitionResponseSchema,
  type GeoPoint,
} from '@alocidadao/shared';
import { and, asc, eq, isNotNull } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { addDays, todayInSaoPaulo } from './occurrences.js';
import { pendingUtilityNote } from '../workflow/pending-utility.js';
import { panelAuthHeader } from '../test/panel.js';
import { daysAgo, metersNorth, panelFixtures } from '../test/panel-fixtures.js';
import { appAuthHeader, testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Cartão #14: "Pendente (concessionária)". A etapa vem do Fluxo padrão (migração 0064) e o motor
// leva a ocorrência e os relatos para o status `pending_utility`, sem prazo.

const { occurrenceWorkflows, occurrences, requests, statusEvents, workOrders } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

const CENTER: GeoPoint = { lat: -22.71, lng: -46.71 };
const NOTE = 'Vazamento na rede de água. Protocolo aberto na concessionária.';

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

/** Prefeitura de teste com uma ocorrência em triagem e um relato. */
async function seedTriage() {
  const seed = await fx.seedPanelTenant();
  const adminId = await fx.newAdmin(seed.tenantId);
  const occurrenceId = await fx.addOccurrence(seed.tenantId, {
    categoryId: seed.potholeId,
    at: CENTER,
    createdAt: daysAgo(1),
  });
  const request = await fx.addRequest(seed.tenantId, {
    occurrenceId,
    categoryId: seed.potholeId,
    citizenId: seed.citizenId,
    at: CENTER,
    createdAt: daysAgo(1),
  });
  return { ...seed, adminId, occurrenceId, requestId: request.id };
}

describe('Pendente (concessionária) no motor (#14)', () => {
  it('a triagem oferece a pendência e o motor leva ocorrência e relato a pending_utility, sem prazo', async () => {
    const s = await seedTriage();
    const headers = await panelAuthHeader(appDb.db, s.adminId, s.tenantId);

    const workflow = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${s.occurrenceId}/workflow`,
      headers,
    });
    expect(workflow.statusCode).toBe(200);
    const offered = occurrenceWorkflowSchema
      .parse(workflow.json())
      .availableTransitions.find((t) => t.key === 'pendente_concessionaria');
    expect(offered).toMatchObject({
      toPublicStatus: 'pending_utility',
      visibleToCitizen: true,
    });

    const res = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${s.occurrenceId}/workflow/transitions`,
      headers,
      payload: { transition: 'pendente_concessionaria', comment: NOTE },
    });
    expect(res.statusCode).toBe(200);
    expect(workflowTransitionResponseSchema.parse(res.json()).currentStepKey).toBe(
      'pendente_concessionaria',
    );

    await withContext(owner.db, { tenantId: s.tenantId }, async (tx) => {
      const [occurrence] = await tx
        .select({ status: occurrences.status })
        .from(occurrences)
        .where(eq(occurrences.id, s.occurrenceId));
      expect(occurrence!.status).toBe('pending_utility');

      const [request] = await tx
        .select({ status: requests.status })
        .from(requests)
        .where(eq(requests.id, s.requestId));
      expect(request!.status).toBe('pending_utility');

      // Sem prazo: a espera não atrasa a prefeitura.
      const [instance] = await tx
        .select({ stepDueAt: occurrenceWorkflows.stepDueAt })
        .from(occurrenceWorkflows)
        .where(eq(occurrenceWorkflows.occurrenceId, s.occurrenceId));
      expect(instance!.stepDueAt).toBeNull();

      // A observação vai junto do evento do relato (o cidadão a vê no histórico).
      const events = await tx
        .select({ toStatus: statusEvents.toStatus, comment: statusEvents.comment })
        .from(statusEvents)
        .where(and(eq(statusEvents.requestId, s.requestId), isNotNull(statusEvents.fromStatus)));
      expect(events).toEqual([{ toStatus: 'pending_utility', comment: NOTE }]);
    });
  });

  it('cria a instância na etapa pendente para uma ocorrência que já estava pending_utility', async () => {
    const s = await seedTriage();
    await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx
        .update(occurrences)
        .set({ status: 'pending_utility' })
        .where(eq(occurrences.id, s.occurrenceId)),
    );
    const headers = await panelAuthHeader(appDb.db, s.adminId, s.tenantId);
    const res = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${s.occurrenceId}/workflow`,
      headers,
    });
    expect(res.statusCode).toBe(200);
    const workflow = occurrenceWorkflowSchema.parse(res.json());
    expect(workflow.currentStep.key).toBe('pendente_concessionaria');
    expect(workflow.availableTransitions.map((t) => t.key)).toEqual([
      'retomar_execucao',
      'devolver_triagem',
      'recusar',
    ]);
  });
});

/** Data local de amanhã (prazo da equipe). */
const tomorrow = () => new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);

/** Triagem com uma equipe e um agente da secretaria de Obras. */
async function seedWithTeam() {
  const s = await seedTriage();
  const teamId = await fx.addTeam(s.tenantId, { departmentId: s.worksId, name: 'Equipe Asfalto' });
  const agentId = await fx.addAgent(s.tenantId, teamId, 'active');
  const headers = await panelAuthHeader(appDb.db, s.adminId, s.tenantId);
  return { ...s, teamId, agentId, headers };
}

type Seeded = Awaited<ReturnType<typeof seedWithTeam>>;

async function transition(s: Seeded, payload: Record<string, unknown>) {
  const res = await app.inject({
    method: 'POST',
    url: `/panel/occurrences/${s.occurrenceId}/workflow/transitions`,
    headers: s.headers,
    payload,
  });
  expect(res.statusCode, res.body).toBe(200);
  return workflowTransitionResponseSchema.parse(res.json());
}

async function statuses(s: Seeded) {
  return withContext(owner.db, { tenantId: s.tenantId }, async (tx) => {
    const [occurrence] = await tx
      .select({ status: occurrences.status })
      .from(occurrences)
      .where(eq(occurrences.id, s.occurrenceId));
    const [request] = await tx
      .select({ status: requests.status })
      .from(requests)
      .where(eq(requests.id, s.requestId));
    const orders = await tx
      .select({ id: workOrders.id, status: workOrders.status })
      .from(workOrders)
      .where(eq(workOrders.occurrenceId, s.occurrenceId))
      .orderBy(asc(workOrders.createdAt), asc(workOrders.id));
    return { occurrence: occurrence!.status, request: request!.status, orders };
  });
}

async function agentImpediment(s: Seeded, workOrderId: string) {
  const res = await app.inject({
    method: 'POST',
    url: `/agent/work-orders/${workOrderId}/actions`,
    headers: { ...(await appAuthHeader(appDb.db, s.agentId)), 'x-tenant-id': s.tenantId },
    payload: {
      clientActionId: randomUUID(),
      action: 'report_impediment',
      occurredAt: new Date().toISOString(),
      note: 'Água minando no fundo do buraco',
      impedimentReason: 'utility_leak',
      photoKeys: [],
      connection: {
        networkType: 'wifi',
        cellularGeneration: null,
        apiLatencyMs: 80,
        uploadDurationMs: null,
        sentOffline: false,
      },
    },
  });
  expect(res.statusCode, res.body).toBe(200);
}

describe('Pendente (concessionária) no painel (#14)', () => {
  it('relato parecido sem decisão (#50): encaminhar e atribuir pelo fluxo dão 409; recusar não', async () => {
    const s = await seedWithTeam();
    const twin = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: metersNorth(CENTER, 10),
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId: twin,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: metersNorth(CENTER, 10),
    });
    const attempt = (payload: Record<string, unknown>) =>
      app.inject({
        method: 'POST',
        url: `/panel/occurrences/${s.occurrenceId}/workflow/transitions`,
        headers: s.headers,
        payload,
      });

    for (const payload of [
      { transition: 'pendente_concessionaria' },
      { transition: 'atribuir', teamId: s.teamId, dueDate: addDays(todayInSaoPaulo(), 2) },
    ]) {
      const blocked = await attempt(payload);
      expect(blocked.statusCode, blocked.body).toBe(409);
      expect(blocked.json()).toEqual({ code: 'merge_suggestion_pending' });
    }
    expect((await statuses(s)).occurrence).toBe('triage');

    // "É outro problema" libera.
    await fx.separate(s.tenantId, s.occurrenceId, twin);
    await transition(s, { transition: 'pendente_concessionaria' });
    expect((await statuses(s)).occurrence).toBe('pending_utility');
  });

  it('relato parecido novo (#50) não trava quem já está em execução', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'atribuir', teamId: s.teamId, dueDate: tomorrow() });
    const first = (await statuses(s)).orders[0]!;
    // Um cidadão relata perto depois: nasce outra ocorrência na triagem, sugerida para esta.
    const twin = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: metersNorth(CENTER, 10),
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId: twin,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: metersNorth(CENTER, 10),
    });

    // Impedimento → concessionária, retomar (OS nova) e execução → concessionária seguem livres.
    await agentImpediment(s, first.id);
    await transition(s, { transition: 'pendente_concessionaria' });
    await transition(s, { transition: 'retomar_execucao', teamId: s.teamId, dueDate: tomorrow() });
    await transition(s, { transition: 'pendente_concessionaria' });
    expect((await statuses(s)).occurrence).toBe('pending_utility');
  });

  it('relato parecido sem decisão (#50) não impede recusar', async () => {
    const s = await seedWithTeam();
    const twin = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: metersNorth(CENTER, 10),
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId: twin,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: metersNorth(CENTER, 10),
    });
    await transition(s, {
      transition: 'recusar',
      reason: 'Fora da área atendida pela prefeitura neste momento.',
    });
    expect((await statuses(s)).occurrence).toBe('rejected');
  });

  it('entra pelo impedimento "vazamento", retoma com OS nova, entra pela execução, devolve e recusa', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'atribuir', teamId: s.teamId, dueDate: tomorrow() });
    const first = (await statuses(s)).orders[0]!;

    // O agente registra o vazamento; o cidadão só muda quando o gestor confirma.
    await agentImpediment(s, first.id);
    const [stored] = await owner.db
      .select({ reason: workOrders.impedimentReason })
      .from(workOrders)
      .where(eq(workOrders.id, first.id));
    expect(stored!.reason).toBe('utility_leak');
    expect(await statuses(s)).toMatchObject({ occurrence: 'in_progress', request: 'in_progress' });
    const atImpediment = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${s.occurrenceId}/workflow`,
      headers: s.headers,
    });
    expect(occurrenceWorkflowSchema.parse(atImpediment.json()).currentStep.key).toBe('impedimento');

    const fromImpediment = await transition(s, { transition: 'pendente_concessionaria' });
    expect(fromImpediment.currentStepKey).toBe('pendente_concessionaria');
    expect(await statuses(s)).toEqual({
      occurrence: 'pending_utility',
      request: 'pending_utility',
      orders: [{ id: first.id, status: 'cancelled' }],
    });

    // Retomar: OS nova para a equipe, relato volta a "em atendimento".
    await transition(s, { transition: 'retomar_execucao', teamId: s.teamId, dueDate: tomorrow() });
    const resumed = await statuses(s);
    expect(resumed).toMatchObject({ occurrence: 'in_progress', request: 'in_progress' });
    expect(resumed.orders.map((order) => order.status)).toEqual(['cancelled', 'assigned']);

    // Da execução com OS ativa: a OS é cancelada.
    await transition(s, { transition: 'pendente_concessionaria' });
    const again = await statuses(s);
    expect(again.occurrence).toBe('pending_utility');
    expect(again.orders.map((order) => order.status)).toEqual(['cancelled', 'cancelled']);

    await transition(s, { transition: 'devolver_triagem' });
    expect(await statuses(s)).toMatchObject({ occurrence: 'triage', request: 'open' });

    await transition(s, { transition: 'pendente_concessionaria' });
    await transition(s, {
      transition: 'recusar',
      reason: 'A concessionária vai refazer a via inteira na obra da rede.',
    });
    expect(await statuses(s)).toMatchObject({ occurrence: 'rejected', request: 'rejected' });
  });

  it('lista, contador, mapa e resumo mostram a pendência no alcance, sem prazo', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'pendente_concessionaria' });
    const outsider = await fx.newManager(s.tenantId, [s.lightsId], 'Gestor da Iluminação');
    const outsiderHeaders = await panelAuthHeader(appDb.db, outsider, s.tenantId);
    const get = async (url: string, headers = s.headers) => {
      const res = await app.inject({ method: 'GET', url, headers });
      expect(res.statusCode, res.body).toBe(200);
      return res.json();
    };

    const list = utilityPendingResponseSchema.parse(await get('/panel/utility-pending'));
    expect(list.total).toBe(1);
    expect(list.items[0]).toMatchObject({
      occurrenceId: s.occurrenceId,
      categoryName: 'Buraco',
      requestCount: 1,
    });
    expect(Date.now() - Date.parse(list.items[0]!.pendingSince)).toBeLessThan(60_000);
    expect(panelCountsSchema.parse(await get('/panel/counts'))).toMatchObject({
      triage: 0,
      utilityPending: 1,
    });

    // Gestor de outra secretaria não vê.
    expect(
      utilityPendingResponseSchema.parse(await get('/panel/utility-pending', outsiderHeaders)),
    ).toEqual({ total: 0, items: [] });
    expect(
      panelCountsSchema.parse(await get('/panel/counts', outsiderHeaders)).utilityPending,
    ).toBe(0);

    const map = occurrenceMapResponseSchema.parse(await get('/panel/occurrences'));
    const point = map.items.find((item) => item.id === s.occurrenceId);
    expect(point).toMatchObject({ status: 'pending_utility' });
    expect(occurrenceSummarySchema.parse(await get('/panel/occurrences/summary'))).toMatchObject({
      pendingUtility: 1,
      overdue: 0,
    });
  });

  it('a triagem sugere juntar com a pendente, e a junção leva o relato novo à pendência', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'pendente_concessionaria', comment: NOTE });
    const newOccurrence = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: metersNorth(CENTER, 10),
    });
    const newRequest = await fx.addRequest(s.tenantId, {
      occurrenceId: newOccurrence,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: metersNorth(CENTER, 10),
    });

    const triage = await app.inject({ method: 'GET', url: '/panel/triage', headers: s.headers });
    const row = triageResponseSchema
      .parse(triage.json())
      .items.find((item) => item.occurrenceId === newOccurrence);
    expect(row?.suggestionCount).toBe(1);

    // A gaveta da nova diz que os relatos vão para a pendente (a mesma regra da junção).
    const drawer = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${newOccurrence}`,
      headers: s.headers,
    });
    const [suggestion] = occurrenceDetailSchema.parse(drawer.json()).suggestions;
    expect(suggestion).toMatchObject({
      occurrenceId: s.occurrenceId,
      hasActiveWorkOrder: false,
      suggestedStays: true,
    });
    // Da pendente, a nova não fica.
    const fromPending = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${s.occurrenceId}`,
      headers: s.headers,
    });
    expect(occurrenceDetailSchema.parse(fromPending.json()).suggestions).toEqual([
      expect.objectContaining({ occurrenceId: newOccurrence, suggestedStays: false }),
    ]);

    // Aberta no painel é a nova, mas fica a pendente.
    const merge = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${newOccurrence}/merge`,
      headers: s.headers,
      payload: { otherOccurrenceId: s.occurrenceId },
    });
    expect(merge.statusCode, merge.body).toBe(200);
    expect(merge.json()).toEqual({ survivorId: s.occurrenceId });

    await withContext(owner.db, { tenantId: s.tenantId }, async (tx) => {
      const [moved] = await tx
        .select({ status: requests.status, occurrenceId: requests.occurrenceId })
        .from(requests)
        .where(eq(requests.id, newRequest.id));
      expect(moved).toEqual({ status: 'pending_utility', occurrenceId: s.occurrenceId });
      // Quem foi juntado também recebe a observação do gestor.
      const [event] = await tx
        .select({ comment: statusEvents.comment })
        .from(statusEvents)
        .where(
          and(
            eq(statusEvents.requestId, newRequest.id),
            eq(statusEvents.toStatus, 'pending_utility'),
          ),
        );
      expect(event!.comment).toBe(NOTE);
    });
  });

  it('reclassificar a pendente no mesmo fluxo não troca a observação para quem relatou', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'pendente_concessionaria', comment: NOTE });
    const res = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${s.occurrenceId}/reclassify`,
      headers: s.headers,
      payload: { categoryId: s.lampId, reason: 'Cidadão escolheu a categoria errada.' },
    });
    expect(res.statusCode, res.body).toBe(200);
    // Mesmo fluxo: o motor grava pendente → pendente com a justificativa.
    expect(res.json()).toMatchObject({ workflowChanged: false });
    const note = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      pendingUtilityNote(tx, s.tenantId, s.occurrenceId),
    );
    expect(note).toBe(NOTE);
  });

  it('junção com ocorrência em atendimento: fica a que tem atividade, e o relato pendente retoma', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'pendente_concessionaria' });
    const working = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: metersNorth(CENTER, 10),
      status: 'in_progress',
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId: working,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: metersNorth(CENTER, 10),
      status: 'in_progress',
    });
    await fx.addWorkOrder(s.tenantId, {
      occurrenceId: working,
      teamId: s.teamId,
      status: 'assigned',
    });

    const merge = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${s.occurrenceId}/merge`,
      headers: s.headers,
      payload: { otherOccurrenceId: working },
    });
    expect(merge.statusCode, merge.body).toBe(200);
    expect(merge.json()).toEqual({ survivorId: working });

    const events = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx
        .select({ fromStatus: statusEvents.fromStatus, toStatus: statusEvents.toStatus })
        .from(statusEvents)
        .where(
          and(eq(statusEvents.requestId, s.requestId), eq(statusEvents.occurrenceId, working)),
        ),
    );
    expect(events).toEqual([{ fromStatus: 'pending_utility', toStatus: 'in_progress' }]);
  });

  it('junção de duas pendentes: fica a aberta no painel, e a lista sai da abertura mais recente', async () => {
    const s = await seedWithTeam();
    await transition(s, { transition: 'pendente_concessionaria' });
    const second = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: metersNorth(CENTER, 10),
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId: second,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: metersNorth(CENTER, 10),
    });
    // Encaminhar pede decidir o relato parecido (#50): "É outro problema" antes; juntar continua
    // possível depois (a junção não olha a separação).
    await fx.separate(s.tenantId, s.occurrenceId, second);
    await transition({ ...s, occurrenceId: second }, { transition: 'pendente_concessionaria' });
    // A primeira entrou na pendência há 5 dias.
    await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx
        .update(occurrenceWorkflows)
        .set({ enteredAt: daysAgo(5) })
        .where(eq(occurrenceWorkflows.occurrenceId, s.occurrenceId)),
    );

    const listRes = await app.inject({
      method: 'GET',
      url: '/panel/utility-pending',
      headers: s.headers,
    });
    const list = utilityPendingResponseSchema.parse(listRes.json());
    expect(list.total).toBe(2);
    // A segunda foi aberta depois: vem primeiro (#49), mesmo pendente há menos tempo.
    expect(list.items.map((item) => item.occurrenceId)).toEqual([second, s.occurrenceId]);
    const ascending = utilityPendingResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: '/panel/utility-pending?order=asc',
          headers: s.headers,
        })
      ).json(),
    );
    expect(ascending.items.map((item) => item.occurrenceId)).toEqual([s.occurrenceId, second]);
    const noDue = await app.inject({
      method: 'GET',
      url: '/panel/utility-pending?sort=due',
      headers: s.headers,
    });
    expect(noDue.statusCode).toBe(400);

    const merge = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${second}/merge`,
      headers: s.headers,
      payload: { otherOccurrenceId: s.occurrenceId },
    });
    expect(merge.statusCode, merge.body).toBe(200);
    expect(merge.json()).toEqual({ survivorId: second });
    await withContext(owner.db, { tenantId: s.tenantId }, async (tx) => {
      const [moved] = await tx
        .select({ status: requests.status, occurrenceId: requests.occurrenceId })
        .from(requests)
        .where(eq(requests.id, s.requestId));
      expect(moved).toEqual({ status: 'pending_utility', occurrenceId: second });
    });
  });
});
