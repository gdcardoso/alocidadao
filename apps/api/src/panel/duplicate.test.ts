import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import { SEED_ACTIVITIES, triageResponseSchema, type GeoPoint } from '@alocidadao/shared';
import { and, eq, inArray } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader } from '../test/panel.js';
import { daysAgo, metersNorth, panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Cartão #12: duplicidade do Buraco na via por raio. A sugestão usa o raio da categoria (30 m no
// catálogo), a junção leva a solicitação para a ocorrência que já tem OS sem abrir outra, e o
// cidadão dela passa a receber os avisos dessa ocorrência.

const { activities, categories, notificationOutbox, workOrders } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

const CENTER: GeoPoint = { lat: -22.7, lng: -46.7 };
// Raio do catálogo para Pavimentação e Vias (o antigo Buraco na via).
const POTHOLE_RADIUS_M = SEED_ACTIVITIES.find(
  (a) => a.name === 'Pavimentação e Vias',
)!.clusterRadiusM;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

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

/** Prefeitura de teste com o "Buraco" no raio do catálogo do Buraco na via. */
async function seedPotholeTenant(radiusM = POTHOLE_RADIUS_M) {
  const seed = await fx.seedPanelTenant();
  // O raio é da atividade (a liberação copia): o Buraco passa a ser uma atividade com o raio dado.
  const [activity] = await owner.db
    .insert(activities)
    .values({ name: `Buraco a ${radiusM} m ${randomUUID()}`, clusterRadiusM: radiusM })
    .returning({ id: activities.id });
  await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
    tx
      .update(categories)
      .set({ activityId: activity!.id })
      .where(eq(categories.id, seed.potholeId)),
  );
  return seed;
}

/** Ocorrência em triagem com um relato do cidadão dado, no centro dela. */
async function triageReport(
  seed: Awaited<ReturnType<typeof seedPotholeTenant>>,
  at: GeoPoint,
  citizenId = seed.citizenId,
) {
  const id = await fx.addOccurrence(seed.tenantId, {
    categoryId: seed.potholeId,
    at,
    createdAt: daysAgo(1),
  });
  const request = await fx.addRequest(seed.tenantId, {
    occurrenceId: id,
    categoryId: seed.potholeId,
    citizenId,
    at,
    createdAt: daysAgo(1),
  });
  return { id, request };
}

describe('duplicidade do Buraco na via (#12)', () => {
  it('o catálogo põe o Buraco na via a 30 m', () => {
    expect(POTHOLE_RADIUS_M).toBe(30);
  });

  it('a triagem sugere a 25 m e não a 35 m', async () => {
    const seed = await seedPotholeTenant();
    const adminId = await fx.newAdmin(seed.tenantId);
    const center = await triageReport(seed, CENTER);
    const near = await triageReport(seed, metersNorth(CENTER, 25));
    const far = await triageReport(seed, metersNorth(CENTER, -35));

    const res = await call('GET', '/panel/triage', adminId, seed.tenantId);
    expect(res.statusCode).toBe(200);
    const counts = Object.fromEntries(
      triageResponseSchema
        .parse(res.json())
        .items.map((row) => [row.occurrenceId, row.suggestionCount]),
    );
    // Centro e "near" se sugerem (25 m); "far" está a 35 m do centro e a 60 m de "near".
    expect(counts).toEqual({ [center.id]: 1, [near.id]: 1, [far.id]: 0 });
  });

  it('atividade com raio 0 não sugere duplicidade, nem no mesmo ponto (RF-15)', async () => {
    const seed = await seedPotholeTenant(0);
    const adminId = await fx.newAdmin(seed.tenantId);
    const first = await triageReport(seed, CENTER);
    const same = await triageReport(seed, CENTER);

    const res = await call('GET', '/panel/triage', adminId, seed.tenantId);
    const counts = Object.fromEntries(
      triageResponseSchema
        .parse(res.json())
        .items.map((row) => [row.occurrenceId, row.suggestionCount]),
    );
    expect(counts).toEqual({ [first.id]: 0, [same.id]: 0 });

    const detail = await call('GET', `/panel/occurrences/${first.id}`, adminId, seed.tenantId);
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json().suggestions).toEqual([]);
  });

  it('a junção leva a solicitação para a OS que já existe e o cidadão recebe os avisos dela', async () => {
    const seed = await seedPotholeTenant();
    const teamId = await fx.addTeam(seed.tenantId, { departmentId: seed.worksId, name: 'Equipe' });
    const adminId = await fx.newAdmin(seed.tenantId);
    const review = await fx.seedReview(seed, { teamId, at: CENTER, photoCount: 1 });
    const other = await fx.createCitizen();
    const duplicate = await triageReport(seed, metersNorth(CENTER, 20), other.id);

    const merge = await call(
      'POST',
      `/panel/occurrences/${duplicate.id}/merge`,
      adminId,
      seed.tenantId,
      { otherOccurrenceId: review.occurrenceId },
    );
    expect(merge.statusCode).toBe(200);
    expect(merge.json()).toEqual({ survivorId: review.occurrenceId });

    // Nenhuma OS nova: só a da ocorrência que ficou.
    const orders = await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .select({ id: workOrders.id })
        .from(workOrders)
        .where(inArray(workOrders.occurrenceId, [duplicate.id, review.occurrenceId])),
    );
    expect(orders.map((row) => row.id)).toEqual([review.workOrderId]);

    const publish = await call(
      'POST',
      `/panel/work-orders/${review.workOrderId}/publish`,
      adminId,
      seed.tenantId,
      { publicNote: 'Buraco tapado pela equipe.', publishedPhotoIds: review.photoIds },
    );
    expect(publish.statusCode).toBe(200);

    const pushes = await owner.db
      .select({ kind: notificationOutbox.kind, requestId: notificationOutbox.requestId })
      .from(notificationOutbox)
      .where(and(eq(notificationOutbox.userId, other.id), eq(notificationOutbox.channel, 'push')))
      .orderBy(notificationOutbox.createdAt, notificationOutbox.kind);
    // Entrou numa ocorrência em atendimento e depois recebeu a conclusão para confirmar.
    expect(pushes).toEqual([
      { kind: 'request_in_progress', requestId: duplicate.request.id },
      { kind: 'request_awaiting_confirmation', requestId: duplicate.request.id },
    ]);
  });
});
