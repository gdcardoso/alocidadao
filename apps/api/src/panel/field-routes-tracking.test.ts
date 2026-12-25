import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext, type Transaction } from '@alocidadao/db';
import {
  agentWorkOrderCardSchema,
  createRouteResponseSchema,
  inProgressResponseSchema,
  occurrenceDetailSchema,
  occurrenceWorkflowSchema,
  routeDetailSchema,
  routeListResponseSchema,
  type GeoPoint,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader } from '../test/panel.js';
import { daysAgo, metersNorth, panelFixtures } from '../test/panel-fixtures.js';
import { appAuthHeader, testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import { addDays, todayInSaoPaulo } from './occurrences.js';

// Roteiros (#13, task 4.0): acompanhar, reordenar, tirar parada e o roteiro no cartão do agente.

const { notificationOutbox, occurrenceStepEvents, requests, statusEvents, workOrders } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

const CENTER: GeoPoint = { lat: -16.7, lng: -49.27 };

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

type Seed = Awaited<ReturnType<typeof fx.seedPanelTenant>>;

async function call(
  method: 'GET' | 'POST' | 'PUT',
  url: string,
  userId: string,
  tenantId: string,
  body?: unknown,
) {
  return app.inject({
    method,
    url,
    headers: await panelAuthHeader(appDb.db, userId, tenantId),
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

async function asAgent(
  method: 'GET' | 'POST',
  url: string,
  userId: string,
  tenantId: string,
  body?: unknown,
) {
  return app.inject({
    method,
    url,
    headers: { ...(await appAuthHeader(appDb.db, userId)), 'x-tenant-id': tenantId },
    ...(body === undefined ? {} : { payload: body as Record<string, unknown> }),
  });
}

function read<T>(tenantId: string, fn: (tx: Transaction) => Promise<T>) {
  return withContext(owner.db, { tenantId }, fn);
}

async function pothole(seed: Seed, at: GeoPoint) {
  const id = await fx.addOccurrence(seed.tenantId, {
    categoryId: seed.potholeId,
    at,
    createdAt: daysAgo(1),
  });
  await fx.addRequest(seed.tenantId, {
    occurrenceId: id,
    categoryId: seed.potholeId,
    citizenId: seed.citizenId,
    at,
    address: 'Rua 1',
    status: 'open',
    createdAt: daysAgo(1),
  });
  return id;
}

/** Prefeitura com gestor de Obras, duas equipes, um agente e um roteiro de `size` paradas. */
async function routeOf(size: number) {
  const seed = await fx.seedPanelTenant();
  const managerId = await fx.newManager(seed.tenantId, [seed.worksId]);
  const teamId = await fx.addTeam(seed.tenantId, {
    departmentId: seed.worksId,
    name: 'Tapa-buraco',
  });
  const otherTeamId = await fx.addTeam(seed.tenantId, {
    departmentId: seed.worksId,
    name: 'Equipe B',
  });
  const agentId = await fx.addAgent(seed.tenantId, teamId, 'active');
  const stops: string[] = [];
  for (let i = 0; i < size; i++) stops.push(await pothole(seed, metersNorth(CENTER, i * 100)));
  // Abre o workflow (padrão) de cada uma, como a abertura do relato faria.
  for (const id of stops)
    await call('GET', `/panel/occurrences/${id}/workflow`, managerId, seed.tenantId);
  const created = await call('POST', '/panel/routes', managerId, seed.tenantId, {
    name: 'Setor Norte',
    teamId,
    dueDate: addDays(todayInSaoPaulo(), 3),
    instructions: null,
    stops,
  });
  expect(created.statusCode, created.body).toBe(200);
  const { routeId, workOrderIds } = createRouteResponseSchema.parse(created.json());
  return { seed, managerId, teamId, otherTeamId, agentId, stops, routeId, workOrderIds };
}

const setStatus = (tenantId: string, workOrderId: string, status: WorkOrderStatus) =>
  read(tenantId, (tx) =>
    tx.update(workOrders).set({ status }).where(eq(workOrders.id, workOrderId)),
  );

async function detail(tenantId: string, userId: string, routeId: string) {
  const response = await call('GET', `/panel/routes/${routeId}`, userId, tenantId);
  expect(response.statusCode, response.body).toBe(200);
  return routeDetailSchema.parse(response.json());
}

async function list(tenantId: string, userId: string, state: 'open' | 'closed') {
  const response = await call('GET', `/panel/routes?state=${state}`, userId, tenantId);
  expect(response.statusCode, response.body).toBe(200);
  return routeListResponseSchema.parse(response.json()).items;
}

describe('GET /panel/routes e /panel/routes/:id', () => {
  it('calcula o estado das paradas pelo status das atividades e encerra sem pendentes', async () => {
    const { seed, managerId, otherTeamId, agentId, routeId, workOrderIds } = await routeOf(4);
    const [w1, w2, w3, w4] = workOrderIds as [string, string, string, string];

    let route = await detail(seed.tenantId, managerId, routeId);
    expect(route).toMatchObject({
      name: 'Setor Norte',
      teamName: 'Tapa-buraco',
      departmentName: 'Obras',
      total: 4,
      pending: 4,
      closed: false,
    });
    expect(route.stops.map((stop) => [stop.position, stop.state, stop.canOpen])).toEqual([
      [1, 'pending', true],
      [2, 'pending', true],
      [3, 'pending', true],
      [4, 'pending', true],
    ]);
    expect(route.stops[0]!.protocol).toMatch(/\d/);

    // Concluída pelo agente (aguardando revisão), impedida pelo agente e reatribuída pelo gestor.
    await setStatus(seed.tenantId, w1, 'awaiting_review');
    const impeded = await asAgent(
      'POST',
      `/agent/work-orders/${w2}/actions`,
      agentId,
      seed.tenantId,
      {
        clientActionId: randomUUID(),
        action: 'report_impediment',
        occurredAt: new Date().toISOString(),
        note: 'Rua interditada',
        impedimentReason: 'missing_material',
        photoKeys: [],
        connection: {
          networkType: 'wifi',
          cellularGeneration: null,
          apiLatencyMs: 50,
          uploadDurationMs: null,
          sentOffline: false,
        },
      },
    );
    expect(impeded.statusCode, impeded.body).toBe(200);
    const reassigned = await call(
      'POST',
      `/panel/work-orders/${w3}/reassign`,
      managerId,
      seed.tenantId,
      {
        teamId: otherTeamId,
        dueDate: addDays(todayInSaoPaulo(), 3),
        instructions: null,
      },
    );
    expect(reassigned.statusCode, reassigned.body).toBe(200);

    route = await detail(seed.tenantId, managerId, routeId);
    expect(route.stops.map((stop) => stop.state)).toEqual(['done', 'impeded', 'left', 'pending']);
    expect(route.stops[2]!.leftReason).toBe('Reatribuída a Equipe B');
    expect(route).toMatchObject({
      total: 3,
      done: 1,
      impeded: 1,
      pending: 1,
      left: 1,
      closed: false,
    });
    // A lista conta no banco com a mesma regra do detalhe.
    expect(await list(seed.tenantId, managerId, 'open')).toEqual([
      expect.objectContaining({ id: routeId, total: 3, done: 1, impeded: 1, pending: 1, left: 1 }),
    ]);
    expect(await list(seed.tenantId, managerId, 'closed')).toEqual([]);

    // A última pendente concluída: o roteiro encerra, mesmo com uma impedida.
    await setStatus(seed.tenantId, w4, 'completed');
    route = await detail(seed.tenantId, managerId, routeId);
    expect(route).toMatchObject({ pending: 0, closed: true });
    expect(await list(seed.tenantId, managerId, 'open')).toEqual([]);
    expect((await list(seed.tenantId, managerId, 'closed')).map((row) => row.id)).toEqual([
      routeId,
    ]);

    // Reagendar a impedida reabre o roteiro (o estado é sempre o atual).
    await setStatus(seed.tenantId, w2, 'assigned');
    expect((await detail(seed.tenantId, managerId, routeId)).closed).toBe(false);
  });

  it('risco (#11): a lista e o detalhe dizem se alguma parada ainda no roteiro tem risco', async () => {
    const { seed, managerId, routeId, stops, workOrderIds } = await routeOf(2);
    expect((await list(seed.tenantId, managerId, 'open'))[0]).toMatchObject({ hasRisk: false });
    await read(seed.tenantId, (tx) =>
      tx
        .update(requests)
        .set({
          extra: {
            answers: [
              { questionId: randomUUID(), text: 'No meio da pista?', risk: true, answer: true },
            ],
          },
        })
        .where(eq(requests.occurrenceId, stops[0]!)),
    );
    expect((await list(seed.tenantId, managerId, 'open'))[0]).toMatchObject({ hasRisk: true });
    expect(await detail(seed.tenantId, managerId, routeId)).toMatchObject({ hasRisk: true });
    // A parada com risco saiu (cancelada): o roteiro deixa de ter risco.
    await setStatus(seed.tenantId, workOrderIds[0]!, 'cancelled');
    expect((await list(seed.tenantId, managerId, 'open'))[0]).toMatchObject({ hasRisk: false });
    expect(await detail(seed.tenantId, managerId, routeId)).toMatchObject({ hasRisk: false });
  });

  it('a atividade na gaveta diz de que roteiro é parada, com o número como no detalhe', async () => {
    const { seed, managerId, routeId, stops, workOrderIds } = await routeOf(3);
    const routeOfStop = async (occurrenceId: string) => {
      const res = await call('GET', `/panel/occurrences/${occurrenceId}`, managerId, seed.tenantId);
      expect(res.statusCode, res.body).toBe(200);
      return occurrenceDetailSchema.parse(res.json()).activeWorkOrder?.route;
    };
    expect(await routeOfStop(stops[1]!)).toMatchObject({
      id: routeId,
      name: 'Setor Norte',
      stopNumber: 2,
      stopCount: 3,
    });
    // A primeira saiu (cancelada): a segunda vira a parada 1 de 2, como no detalhe.
    await setStatus(seed.tenantId, workOrderIds[0]!, 'cancelled');
    expect(await routeOfStop(stops[1]!)).toMatchObject({ stopNumber: 1, stopCount: 2 });
    // Tirada do roteiro: segue como avulsa, sem roteiro.
    await read(seed.tenantId, (tx) =>
      tx
        .update(workOrders)
        .set({ routeRemovedAt: new Date() })
        .where(eq(workOrders.id, workOrderIds[2]!)),
    );
    expect(await routeOfStop(stops[2]!)).toBeNull();
  });

  it('Em atendimento marca a parada de roteiro, com o mesmo número da gaveta', async () => {
    const { seed, managerId, routeId, stops } = await routeOf(3);
    const res = await call('GET', '/panel/in-progress', managerId, seed.tenantId);
    expect(res.statusCode, res.body).toBe(200);
    const items = inProgressResponseSchema.parse(res.json()).items;
    expect(items.find((item) => item.occurrenceId === stops[1])?.route).toEqual({
      id: routeId,
      name: 'Setor Norte',
      stopNumber: 2,
      stopCount: 3,
    });
  });

  it('gestor de outra secretaria leva 404 e não vê o roteiro na lista; o Admin vê', async () => {
    const { seed, routeId } = await routeOf(2);
    const lightsManager = await fx.newManager(seed.tenantId, [seed.lightsId]);
    const adminId = await fx.newAdmin(seed.tenantId);
    expect(
      (await call('GET', `/panel/routes/${routeId}`, lightsManager, seed.tenantId)).statusCode,
    ).toBe(404);
    expect(await list(seed.tenantId, lightsManager, 'open')).toEqual([]);
    expect((await detail(seed.tenantId, adminId, routeId)).id).toBe(routeId);
    // Ajustar também é recusado a quem não vê.
    const reorder = await call(
      'PUT',
      `/panel/routes/${routeId}/order`,
      lightsManager,
      seed.tenantId,
      {
        workOrderIds: [randomUUID()],
      },
    );
    expect(reorder.statusCode).toBe(404);
  });
});

describe('PUT /panel/routes/:id/order', () => {
  it('as pendentes trocam as posições entre si; a concluída fica onde está', async () => {
    const { seed, managerId, routeId, workOrderIds } = await routeOf(4);
    const [w1, w2, w3, w4] = workOrderIds as [string, string, string, string];
    await setStatus(seed.tenantId, w2, 'awaiting_review');

    const response = await call('PUT', `/panel/routes/${routeId}/order`, managerId, seed.tenantId, {
      workOrderIds: [w4, w1, w3],
    });
    expect(response.statusCode, response.body).toBe(200);
    const route = routeDetailSchema.parse(response.json());
    expect(route.stops.map((stop) => [stop.position, stop.workOrderId])).toEqual([
      [1, w4],
      [2, w2],
      [3, w1],
      [4, w3],
    ]);
  });

  it('recusa com 422 uma concluída, uma de fora ou uma pendente a menos', async () => {
    const { seed, managerId, routeId, workOrderIds } = await routeOf(3);
    const [w1, w2, w3] = workOrderIds as [string, string, string];
    await setStatus(seed.tenantId, w3, 'awaiting_review');
    for (const ids of [[w1, w2, w3], [w1, randomUUID()], [w2]]) {
      const response = await call(
        'PUT',
        `/panel/routes/${routeId}/order`,
        managerId,
        seed.tenantId,
        {
          workOrderIds: ids,
        },
      );
      expect(response.statusCode).toBe(422);
      expect(response.json()).toEqual({ code: 'route_order_invalid' });
    }
  });
});

describe('POST /panel/routes/:id/stops/:workOrderId/remove', () => {
  it('a atividade segue com a equipe e o prazo, sem roteiro no agente, e fica no histórico', async () => {
    const { seed, managerId, agentId, routeId, stops, workOrderIds } = await routeOf(3);
    const [w1, w2] = workOrderIds as [string, string, string];

    // Antes: o agente vê as três como paradas do roteiro, na ordem.
    const before = z
      .array(agentWorkOrderCardSchema)
      .parse((await asAgent('GET', '/agent/work-orders', agentId, seed.tenantId)).json());
    const cardBefore = before.find((card) => card.id === w2)!;
    expect(cardBefore.route).toEqual({ id: routeId, name: 'Setor Norte', position: 2, total: 3 });

    const response = await call(
      'POST',
      `/panel/routes/${routeId}/stops/${w2}/remove`,
      managerId,
      seed.tenantId,
    );
    expect(response.statusCode, response.body).toBe(200);
    const route = routeDetailSchema.parse(response.json());
    expect(route.stops.map((stop) => stop.state)).toEqual(['pending', 'pending', 'removed']);
    expect(route).toMatchObject({ total: 2, left: 1 });

    const [order] = await read(seed.tenantId, (tx) =>
      tx.select().from(workOrders).where(eq(workOrders.id, w2)),
    );
    expect(order).toMatchObject({ status: 'assigned', routeId });
    expect(order!.routeRemovedAt).not.toBeNull();

    // Agente: a tirada vira avulsa; as outras recontam a posição.
    const after = z
      .array(agentWorkOrderCardSchema)
      .parse((await asAgent('GET', '/agent/work-orders', agentId, seed.tenantId)).json());
    expect(after.find((card) => card.id === w2)!.route).toBeNull();
    expect(after.find((card) => card.id === workOrderIds[2])!.route).toMatchObject({
      position: 2,
      total: 2,
    });
    // O detalhe (`/agent/work-orders/:id`) usa o mesmo `toCard`; aqui não há storage para ele.

    // Histórico: o evento da atividade e o do workflow, com o marcador do roteiro.
    const events = await read(seed.tenantId, (tx) =>
      tx
        .select({ details: statusEvents.details, comment: statusEvents.comment })
        .from(statusEvents)
        .where(
          and(
            eq(statusEvents.workOrderId, w2),
            eq(statusEvents.comment, 'Tirada do roteiro Setor Norte'),
          ),
        ),
    );
    expect(events).toEqual([
      {
        comment: 'Tirada do roteiro Setor Norte',
        details: { routeRemoved: { id: routeId, name: 'Setor Norte' } },
      },
    ]);
    const steps = await read(seed.tenantId, (tx) =>
      tx
        .select({ kind: occurrenceStepEvents.eventKind })
        .from(occurrenceStepEvents)
        .where(eq(occurrenceStepEvents.occurrenceId, stops[1]!)),
    );
    expect(steps.map((step) => step.kind)).toContain('route_removed');
    const workflow = occurrenceWorkflowSchema.parse(
      (
        await call('GET', `/panel/occurrences/${stops[1]}/workflow`, managerId, seed.tenantId)
      ).json(),
    );
    const removed = workflow.history.find((event) => event.eventKind === 'route_removed');
    expect(removed?.route).toEqual({ id: routeId, name: 'Setor Norte', position: null });
    const entered = workflow.history.find((event) => event.transitionKey === 'atribuir');
    expect(entered?.route).toEqual({ id: routeId, name: 'Setor Norte', position: 2 });

    // Tirar de novo ou uma concluída: 409.
    const again = await call(
      'POST',
      `/panel/routes/${routeId}/stops/${w2}/remove`,
      managerId,
      seed.tenantId,
    );
    expect(again.statusCode).toBe(409);
    await setStatus(seed.tenantId, w1, 'awaiting_review');
    const done = await call(
      'POST',
      `/panel/routes/${routeId}/stops/${w1}/remove`,
      managerId,
      seed.tenantId,
    );
    expect(done.statusCode).toBe(409);
    expect(done.json()).toEqual({ code: 'route_stop_not_pending' });
  });
});

describe('cartão do agente', () => {
  it('atividade avulsa vem com route nulo', async () => {
    const seed = await fx.seedPanelTenant();
    const managerId = await fx.newManager(seed.tenantId, [seed.worksId]);
    const teamId = await fx.addTeam(seed.tenantId, { departmentId: seed.worksId, name: 'Equipe' });
    const agentId = await fx.addAgent(seed.tenantId, teamId, 'active');
    const id = await pothole(seed, CENTER);
    await call('POST', `/panel/occurrences/${id}/assign`, managerId, seed.tenantId, {
      teamId,
      dueDate: addDays(todayInSaoPaulo(), 2),
      instructions: null,
    });
    const items = z
      .array(agentWorkOrderCardSchema)
      .parse((await asAgent('GET', '/agent/work-orders', agentId, seed.tenantId)).json());
    expect(items).toHaveLength(1);
    expect(items[0]!.route).toBeNull();
  });
});

describe('saídas por outros caminhos', () => {
  it('qualquer cancelamento (recusa, reclassificação, timer) deixa a parada como saiu, com o motivo', async () => {
    const { seed, managerId, routeId, stops, workOrderIds } = await routeOf(2);
    const [w1] = workOrderIds as [string, string];
    // O mesmo que o motor grava ao reclassificar ou recusar: atividade cancelada e o comentário.
    await read(seed.tenantId, async (tx) => {
      await tx.update(workOrders).set({ status: 'cancelled' }).where(eq(workOrders.id, w1));
      await tx.insert(statusEvents).values({
        tenantId: seed.tenantId,
        occurrenceId: stops[0]!,
        workOrderId: w1,
        fromStatus: 'assigned',
        toStatus: 'cancelled',
        actorUserId: managerId,
        comment: 'Na verdade é iluminação pública',
      });
    });
    const route = await detail(seed.tenantId, managerId, routeId);
    expect(route.stops[0]).toMatchObject({
      state: 'left',
      leftReason: 'Na verdade é iluminação pública',
    });
    expect(route).toMatchObject({ total: 1, left: 1, pending: 1 });
  });

  it('tirar uma parada com ajuste pedido não avisa o agente de novo', async () => {
    const { seed, managerId, routeId, stops, workOrderIds } = await routeOf(2);
    const [w1] = workOrderIds as [string, string];
    await read(seed.tenantId, async (tx) => {
      await tx.update(workOrders).set({ status: 'rework_requested' }).where(eq(workOrders.id, w1));
      await tx.insert(statusEvents).values({
        tenantId: seed.tenantId,
        occurrenceId: stops[0]!,
        workOrderId: w1,
        fromStatus: 'awaiting_review',
        toStatus: 'rework_requested',
        actorUserId: managerId,
        comment: 'Faltou sinalizar',
      });
    });
    const reworkPushes = () =>
      read(seed.tenantId, (tx) =>
        tx
          .select({ id: notificationOutbox.id })
          .from(notificationOutbox)
          .where(
            and(
              eq(notificationOutbox.workOrderId, w1),
              eq(notificationOutbox.kind, 'work_order_rework'),
            ),
          ),
      );
    const before = (await reworkPushes()).length;
    expect(before).toBeGreaterThan(0);
    const removed = await call(
      'POST',
      `/panel/routes/${routeId}/stops/${w1}/remove`,
      managerId,
      seed.tenantId,
    );
    expect(removed.statusCode, removed.body).toBe(200);
    expect((await reworkPushes()).length).toBe(before);
  });
});
