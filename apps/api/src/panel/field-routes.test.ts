import { createDatabase, schema, withContext, type Transaction } from '@alocidadao/db';
import {
  BURACO_TEMPLATE_NAME,
  createRouteResponseSchema,
  nearbyResponseSchema,
  routeDetailSchema,
  routeErrorSchema,
  triageResponseSchema,
  workflowDetailSchema,
  workflowTemplatesResponseSchema,
  type GeoPoint,
} from '@alocidadao/shared';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader, staffAuthHeader } from '../test/panel.js';
import { daysAgo, metersNorth, panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import { addDays, todayInSaoPaulo } from './occurrences.js';

// Roteiros (#13, task 3.0): "Selecionar próximos" e criar o roteiro atribuindo tudo de uma vez.

const { notificationOutbox, occurrenceStepEvents, occurrences, routes, statusEvents, workOrders } =
  schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

const CENTER: GeoPoint = { lat: -16.68, lng: -49.25 };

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
  method: 'GET' | 'POST',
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

/** Ocorrência na triagem com um relato (dá o protocolo e o endereço). */
async function pothole(seed: Seed, at: GeoPoint, categoryId = seed.potholeId) {
  const id = await fx.addOccurrence(seed.tenantId, { categoryId, at, createdAt: daysAgo(1) });
  const request = await fx.addRequest(seed.tenantId, {
    occurrenceId: id,
    categoryId,
    citizenId: seed.citizenId,
    at,
    address: 'Rua 1',
    description: 'Buraco',
    status: 'open',
    createdAt: daysAgo(1),
  });
  return { id, protocol: request.protocol };
}

function read<T>(tenantId: string, fn: (tx: Transaction) => Promise<T>) {
  return withContext(owner.db, { tenantId }, fn);
}

async function setup() {
  const seed = await fx.seedPanelTenant();
  const managerId = await fx.newManager(seed.tenantId, [seed.worksId]);
  const teamId = await fx.addTeam(seed.tenantId, {
    departmentId: seed.worksId,
    name: 'Tapa-buraco',
  });
  const agentA = await fx.addAgent(seed.tenantId, teamId, 'active');
  const agentB = await fx.addAgent(seed.tenantId, teamId, 'active');
  return { seed, managerId, teamId, agents: [agentA, agentB] };
}

const routeBody = (teamId: string, stops: string[], extra: Record<string, unknown> = {}) => ({
  name: 'Buracos do Centro',
  teamId,
  dueDate: addDays(todayInSaoPaulo(), 2),
  instructions: 'Levar massa fria.',
  stops,
  ...extra,
});

describe('GET /panel/triage (localização)', () => {
  it('cada linha traz a localização da ocorrência', async () => {
    const { seed, managerId } = await setup();
    await pothole(seed, CENTER);
    const response = await call('GET', '/panel/triage', managerId, seed.tenantId);
    expect(response.statusCode).toBe(200);
    const [row] = triageResponseSchema.parse(response.json()).items;
    expect(row!.location.lat).toBeCloseTo(CENTER.lat, 6);
    expect(row!.location.lng).toBeCloseTo(CENTER.lng, 6);
  });
});

describe('POST /panel/routes com relato parecido (#50)', () => {
  it('a parada com relato parecido sem decisão impede o roteiro, com o motivo', async () => {
    const { seed, managerId, teamId } = await setup();
    const a = await pothole(seed, CENTER);
    await pothole(seed, metersNorth(CENTER, 10)); // parecida de "a", sem decisão
    const far = await pothole(seed, metersNorth(CENTER, 300));
    await fx.separate(seed.tenantId, far.id, a.id);

    const response = await call(
      'POST',
      '/panel/routes',
      managerId,
      seed.tenantId,
      routeBody(teamId, [a.id, far.id]),
    );
    expect(response.statusCode).toBe(409);
    const body = routeErrorSchema.parse(response.json());
    expect(body.code).toBe('route_stops_unavailable');
    expect(body.unavailable).toEqual([{ occurrenceId: a.id, code: 'merge_suggestion_pending' }]);
  });
});

describe('GET /panel/triage/nearby', () => {
  it('traz os da mesma categoria e secretaria na triagem dentro do raio, do mais perto ao mais longe', async () => {
    const { seed, managerId, teamId } = await setup();
    const origin = await pothole(seed, CENTER);
    const near = await pothole(seed, metersNorth(CENTER, 150));
    const nearer = await pothole(seed, metersNorth(CENTER, 60));
    await pothole(seed, metersNorth(CENTER, 800)); // fora de 500 m
    await pothole(seed, metersNorth(CENTER, 40), seed.lampId); // outra categoria
    const assigned = await pothole(seed, metersNorth(CENTER, 30)); // já atribuída
    // Atribuir pede decidir os relatos parecidos (#50).
    for (const other of [origin, near, nearer])
      await fx.separate(seed.tenantId, assigned.id, other.id);
    await call('POST', `/panel/occurrences/${assigned.id}/assign`, managerId, seed.tenantId, {
      teamId,
      dueDate: addDays(todayInSaoPaulo(), 2),
      instructions: null,
    });

    const response = await call(
      'GET',
      `/panel/triage/nearby?occurrenceId=${origin.id}&radius=500`,
      managerId,
      seed.tenantId,
    );
    expect(response.statusCode, response.body).toBe(200);
    const { items } = nearbyResponseSchema.parse(response.json());
    expect(items.map((item) => item.occurrenceId)).toEqual([origin.id, nearer.id, near.id]);
    expect(items[0]!.distanceM).toBeCloseTo(0, 0);
    expect(items[1]!.distanceM).toBeGreaterThan(50);
    expect(items[1]!.distanceM).toBeLessThan(70);
  });

  it('raio fora das opções é 400; relato fora do alcance é 404; fora da triagem é 409', async () => {
    const { seed, managerId, teamId } = await setup();
    const origin = await pothole(seed, CENTER);
    const lamp = await pothole(seed, CENTER, seed.lampId); // Iluminação: fora do alcance do gestor
    expect(
      (
        await call(
          'GET',
          `/panel/triage/nearby?occurrenceId=${origin.id}&radius=300`,
          managerId,
          seed.tenantId,
        )
      ).statusCode,
    ).toBe(400);
    expect(
      (
        await call(
          'GET',
          `/panel/triage/nearby?occurrenceId=${lamp.id}&radius=500`,
          managerId,
          seed.tenantId,
        )
      ).statusCode,
    ).toBe(404);
    await call('POST', `/panel/occurrences/${origin.id}/assign`, managerId, seed.tenantId, {
      teamId,
      dueDate: addDays(todayInSaoPaulo(), 2),
      instructions: null,
    });
    const gone = await call(
      'GET',
      `/panel/triage/nearby?occurrenceId=${origin.id}&radius=500`,
      managerId,
      seed.tenantId,
    );
    expect(gone.statusCode).toBe(409);
  });
});

describe('POST /panel/routes', () => {
  it('cria o roteiro, atribui as paradas na ordem dada e avisa a equipe uma vez', async () => {
    const { seed, managerId, teamId, agents } = await setup();
    const a = await pothole(seed, CENTER);
    const b = await pothole(seed, metersNorth(CENTER, 100));
    const c = await pothole(seed, metersNorth(CENTER, 200));
    const stops = [b.id, a.id, c.id];

    const response = await call(
      'POST',
      '/panel/routes',
      managerId,
      seed.tenantId,
      routeBody(teamId, stops),
    );
    expect(response.statusCode, response.body).toBe(200);
    const { routeId, workOrderIds } = createRouteResponseSchema.parse(response.json());
    expect(workOrderIds).toHaveLength(3);

    const [route] = await read(seed.tenantId, (tx) =>
      tx.select().from(routes).where(eq(routes.id, routeId)),
    );
    expect(route).toMatchObject({
      name: 'Buracos do Centro',
      departmentId: seed.worksId,
      teamId,
      createdBy: managerId,
      instructions: 'Levar massa fria.',
    });

    const orders = await read(seed.tenantId, (tx) =>
      tx
        .select()
        .from(workOrders)
        .where(eq(workOrders.routeId, routeId))
        .orderBy(asc(workOrders.routePosition)),
    );
    expect(orders.map((order) => order.occurrenceId)).toEqual(stops);
    expect(orders.map((order) => order.routePosition)).toEqual([1, 2, 3]);
    for (const order of orders) {
      expect(order).toMatchObject({
        teamId,
        status: 'assigned',
        managerInstructions: 'Levar massa fria.',
        routeRemovedAt: null,
      });
    }

    // Cada ocorrência foi atribuída como uma avulsa: em atendimento, com o workflow em Execução.
    const states = await read(seed.tenantId, (tx) =>
      tx
        .select({ status: occurrences.status })
        .from(occurrences)
        .where(inArray(occurrences.id, stops)),
    );
    expect(states.every((row) => row.status === 'in_progress')).toBe(true);

    // Histórico: a entrada no roteiro no evento da atividade e no do workflow.
    const created = await read(seed.tenantId, (tx) =>
      tx
        .select({ details: statusEvents.details })
        .from(statusEvents)
        .where(
          and(eq(statusEvents.workOrderId, orders[1]!.id), eq(statusEvents.toStatus, 'assigned')),
        ),
    );
    expect(created).toEqual([
      { details: { route: { id: routeId, name: 'Buracos do Centro', position: 2 } } },
    ]);
    // Avisos: nenhuma "Nova atividade"; uma "Novo roteiro" por agente, com o protocolo da 1ª parada.
    const outbox = await read(seed.tenantId, (tx) =>
      tx
        .select({
          userId: notificationOutbox.userId,
          kind: notificationOutbox.kind,
          protocol: notificationOutbox.protocol,
          details: notificationOutbox.details,
        })
        .from(notificationOutbox)
        .where(inArray(notificationOutbox.userId, agents)),
    );
    expect(outbox.filter((row) => row.kind === 'work_order_assigned')).toEqual([]);
    const pushes = outbox.filter((row) => row.kind === 'route_assigned');
    expect(pushes.map((row) => row.userId).toSorted()).toEqual(agents.toSorted());
    for (const push of pushes) {
      expect(push).toMatchObject({
        protocol: b.protocol,
        details: { routeId, routeName: 'Buracos do Centro', stopCount: 3 },
      });
    }
  });

  it('se uma parada saiu da triagem, nada é gravado e o 409 lista as indisponíveis', async () => {
    const { seed, managerId, teamId } = await setup();
    const a = await pothole(seed, CENTER);
    const b = await pothole(seed, metersNorth(CENTER, 100));
    const c = await pothole(seed, metersNorth(CENTER, 200));
    // Outra pessoa atribuiu "b" entre a seleção e a confirmação.
    await call('POST', `/panel/occurrences/${b.id}/assign`, managerId, seed.tenantId, {
      teamId,
      dueDate: addDays(todayInSaoPaulo(), 2),
      instructions: null,
    });
    const unknown = '00000000-0000-4000-8000-000000000999';

    const response = await call(
      'POST',
      '/panel/routes',
      managerId,
      seed.tenantId,
      routeBody(teamId, [a.id, b.id, c.id, unknown]),
    );
    expect(response.statusCode).toBe(409);
    const body = routeErrorSchema.parse(response.json());
    expect(body.code).toBe('route_stops_unavailable');
    expect(
      body.unavailable?.toSorted((x, y) => x.occurrenceId.localeCompare(y.occurrenceId)),
    ).toEqual(
      [
        { occurrenceId: b.id, code: 'occurrence_unavailable' },
        { occurrenceId: unknown, code: 'occurrence_not_found' },
      ].toSorted((x, y) => x.occurrenceId.localeCompare(y.occurrenceId)),
    );

    const stillTriage = await read(seed.tenantId, (tx) =>
      tx
        .select({ status: occurrences.status })
        .from(occurrences)
        .where(inArray(occurrences.id, [a.id, c.id])),
    );
    expect(stillTriage.every((row) => row.status === 'triage')).toBe(true);
    const created = await read(seed.tenantId, (tx) =>
      tx.select().from(routes).where(eq(routes.tenantId, seed.tenantId)),
    );
    expect(created).toEqual([]);
  });

  it('recusa secretarias de destino diferentes, equipe de outra secretaria, prazo vencido e corpo inválido', async () => {
    const { seed, teamId } = await setup();
    const adminId = await fx.newAdmin(seed.tenantId);
    const a = await pothole(seed, CENTER);
    const b = await pothole(seed, metersNorth(CENTER, 100));
    const lamp = await pothole(seed, metersNorth(CENTER, 50), seed.lampId);
    const lightsTeam = await fx.addTeam(seed.tenantId, {
      departmentId: seed.lightsId,
      name: 'Equipe Luz',
    });

    const mixed = await call(
      'POST',
      '/panel/routes',
      adminId,
      seed.tenantId,
      routeBody(teamId, [a.id, lamp.id]),
    );
    expect(mixed.statusCode).toBe(422);
    expect(mixed.json()).toEqual({ code: 'route_mixed_departments' });

    const wrongTeam = await call(
      'POST',
      '/panel/routes',
      adminId,
      seed.tenantId,
      routeBody(lightsTeam, [a.id, b.id]),
    );
    expect(wrongTeam.statusCode).toBe(422);
    expect(wrongTeam.json()).toEqual({ code: 'team_not_eligible' });

    const late = await call(
      'POST',
      '/panel/routes',
      adminId,
      seed.tenantId,
      routeBody(teamId, [a.id, b.id], { dueDate: addDays(todayInSaoPaulo(), -1) }),
    );
    expect(late.statusCode).toBe(422);
    expect(late.json()).toEqual({ code: 'due_date_in_past' });

    const single = await call(
      'POST',
      '/panel/routes',
      adminId,
      seed.tenantId,
      routeBody(teamId, [a.id]),
    );
    expect(single.statusCode).toBe(400);

    const created = await read(seed.tenantId, (tx) =>
      tx.select().from(routes).where(eq(routes.tenantId, seed.tenantId)),
    );
    expect(created).toEqual([]);
  });

  it('gestor não monta roteiro com relato fora do alcance dele, nem com o id em maiúsculas repetido', async () => {
    const { seed, managerId, teamId } = await setup();
    const a = await pothole(seed, CENTER);
    const lamp = await pothole(seed, metersNorth(CENTER, 50), seed.lampId); // Iluminação
    const outside = await call(
      'POST',
      '/panel/routes',
      managerId,
      seed.tenantId,
      routeBody(teamId, [a.id, lamp.id]),
    );
    expect(outside.statusCode).toBe(409);
    expect(routeErrorSchema.parse(outside.json()).unavailable).toEqual([
      { occurrenceId: lamp.id, code: 'occurrence_not_found' },
    ]);
    const repeated = await call(
      'POST',
      '/panel/routes',
      managerId,
      seed.tenantId,
      routeBody(teamId, [a.id, a.id.toUpperCase()]),
    );
    expect(repeated.statusCode).toBe(400);
  });

  it('a atribuição avulsa continua mandando "Nova atividade"', async () => {
    const { seed, managerId, teamId, agents } = await setup();
    const a = await pothole(seed, CENTER);
    const response = await call(
      'POST',
      `/panel/occurrences/${a.id}/assign`,
      managerId,
      seed.tenantId,
      {
        teamId,
        dueDate: addDays(todayInSaoPaulo(), 2),
        instructions: null,
      },
    );
    expect(response.statusCode).toBe(200);
    const rows = await read(seed.tenantId, (tx) =>
      tx
        .select({ kind: notificationOutbox.kind, workOrderId: notificationOutbox.workOrderId })
        .from(notificationOutbox)
        .where(inArray(notificationOutbox.userId, agents)),
    );
    expect(rows.map((row) => row.kind)).toEqual(['work_order_assigned', 'work_order_assigned']);
    const [order] = await read(seed.tenantId, (tx) =>
      tx.select().from(workOrders).where(eq(workOrders.occurrenceId, a.id)),
    );
    expect(order).toMatchObject({ routeId: null, routePosition: null });
  });

  it('pelo fluxo Buraco na via, as paradas vão para Obras mesmo com a Triagem na central', async () => {
    const seed = await fx.seedPanelTenant();
    const worksTeamId = await fx.addTeam(seed.tenantId, {
      departmentId: seed.worksId,
      name: 'Equipe Obras',
    });
    const staffId = await fx.newStaff('admin');
    const staff = await staffAuthHeader(appDb.db, staffId);
    const templates = await app.inject({
      method: 'GET',
      url: '/backoffice/workflow-templates',
      headers: staff,
    });
    const template = workflowTemplatesResponseSchema
      .parse(templates.json())
      .items.find((item) => item.name === BURACO_TEMPLATE_NAME)!;
    const applied = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/from-template`,
      headers: staff,
      payload: {
        templateVersionId: template.latestVersionId,
        name: 'Buraco na via',
        roleMapping: { Central: seed.lightsId, Obras: seed.worksId },
        publishImmediately: true,
      },
    });
    expect(applied.statusCode, applied.body).toBe(201);
    const workflow = workflowDetailSchema.parse(applied.json());
    const linked = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/activities/${seed.potholeId}`,
      headers: staff,
      payload: { workflowId: workflow.id },
    });
    expect(linked.statusCode, linked.body).toBe(200);

    // Gestor da central (Iluminação faz o papel de Central aqui).
    const centralManager = await fx.newManager(seed.tenantId, [seed.lightsId]);
    const adminId = await fx.newAdmin(seed.tenantId);
    const a = await pothole(seed, CENTER);
    const b = await pothole(seed, metersNorth(CENTER, 120));
    // Abrir o workflow cria a instância na Triagem da central (na API real, a abertura do relato).
    for (const id of [a.id, b.id]) {
      const opened = await call('GET', `/panel/occurrences/${id}/workflow`, adminId, seed.tenantId);
      expect(opened.json()).toMatchObject({ currentStep: { key: 'triagem' } });
    }
    const response = await call(
      'POST',
      '/panel/routes',
      centralManager,
      seed.tenantId,
      routeBody(worksTeamId, [a.id, b.id]),
    );
    expect(response.statusCode, response.body).toBe(200);
    const { routeId } = createRouteResponseSchema.parse(response.json());
    const [route] = await read(seed.tenantId, (tx) =>
      tx.select().from(routes).where(eq(routes.id, routeId)),
    );
    expect(route).toMatchObject({ departmentId: seed.worksId, teamId: worksTeamId });

    // Quem criou (a central) acompanha o roteiro de Obras, mas não abre a gaveta das paradas,
    // que agora estão em Obras; outro gestor da central, que não criou, não vê.
    const seen = await call('GET', `/panel/routes/${routeId}`, centralManager, seed.tenantId);
    expect(seen.statusCode, seen.body).toBe(200);
    expect(routeDetailSchema.parse(seen.json()).stops.map((stop) => stop.canOpen)).toEqual([
      false,
      false,
    ]);
    const otherCentral = await fx.newManager(seed.tenantId, [seed.lightsId]);
    expect(
      (await call('GET', `/panel/routes/${routeId}`, otherCentral, seed.tenantId)).statusCode,
    ).toBe(404);
    const worksManager = await fx.newManager(seed.tenantId, [seed.worksId]);
    const worksView = await call('GET', `/panel/routes/${routeId}`, worksManager, seed.tenantId);
    expect(routeDetailSchema.parse(worksView.json()).stops.every((stop) => stop.canOpen)).toBe(
      true,
    );

    // O histórico do workflow registra a entrada no roteiro, na transição "atribuir".
    const steps = await read(seed.tenantId, (tx) =>
      tx
        .select({
          details: occurrenceStepEvents.details,
          key: occurrenceStepEvents.transitionKey,
          to: occurrenceStepEvents.toDepartmentId,
        })
        .from(occurrenceStepEvents)
        .where(eq(occurrenceStepEvents.occurrenceId, b.id)),
    );
    expect(steps).toContainEqual({
      key: 'atribuir',
      to: seed.worksId,
      details: { route: { id: routeId, name: 'Buracos do Centro', position: 2 } },
    });
  });
});
