import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  agentWorkOrderDetailSchema,
  occurrenceDetailSchema,
  reviewDetailSchema,
  workQueueResponseSchema,
  type ConnectionContext,
  type GeoPoint,
} from '@alocidadao/shared';
import { and, desc, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createStorage, newPhotoKey } from '../storage/s3.js';
import { testStorageConfig } from '../storage/test-fixtures.js';
import { panelAuthHeader } from '../test/panel.js';
import { metersNorth, panelFixtures } from '../test/panel-fixtures.js';
import { appAuthHeader, testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Hora do campo (#22): o agente age sem internet e envia horas depois; o servidor corrige o
// relógio do aparelho, grava a hora do campo e o painel mostra e ordena por ela.

const { statusEvents, workOrders } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);
const CENTER: GeoPoint = { lat: -23.3, lng: -47.3 };
const HOUR = 3_600_000;

const storage = createStorage(testStorageConfig);

let app: Awaited<ReturnType<typeof buildApp>>;

/** Foto de verdade no MinIO: concluir exige ao menos uma. */
async function uploadPhoto(tenantId: string) {
  const key = newPhotoKey(tenantId);
  const { url, headers } = await storage.presignUpload(key);
  const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(1000) });
  if (!res.ok) throw new Error(`Falha ao enviar a foto de teste: ${res.status}`);
  return key;
}

const offline: ConnectionContext = {
  networkType: 'cellular',
  cellularGeneration: '4g',
  apiLatencyMs: 300,
  uploadDurationMs: null,
  sentOffline: true,
};

beforeAll(async () => {
  app = await buildApp({
    database: appDb.db,
    auth: testAuthOptions,
    storage,
  });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

/** Prefeitura, equipe, admin e um agente com uma atividade em execução desde `startedHoursAgo`. */
async function seedExecution(startedHoursAgo = 12) {
  const seed = await fx.seedPanelTenant();
  const teamId = await fx.addTeam(seed.tenantId, {
    departmentId: seed.worksId,
    name: `Equipe ${randomUUID().slice(0, 6)}`,
  });
  const adminId = await fx.newAdmin(seed.tenantId);
  const agentId = await fx.addAgent(seed.tenantId, teamId, 'active');
  const occurrenceId = await fx.addOccurrence(seed.tenantId, {
    categoryId: seed.potholeId,
    at: CENTER,
    status: 'in_progress',
  });
  await fx.addRequest(seed.tenantId, {
    occurrenceId,
    categoryId: seed.potholeId,
    citizenId: seed.citizenId,
    at: CENTER,
    status: 'in_progress',
  });
  const workOrderId = await fx.addWorkOrder(seed.tenantId, {
    occurrenceId,
    teamId,
    status: 'in_execution',
  });
  await fx.addWorkOrderEvent(seed.tenantId, {
    occurrenceId,
    workOrderId,
    toStatus: 'in_execution',
    at: new Date(Date.now() - startedHoursAgo * HOUR),
    actorUserId: agentId,
  });
  return { ...seed, teamId, adminId, agentId, occurrenceId, workOrderId };
}

type Seed = Awaited<ReturnType<typeof seedExecution>>;

async function complete(
  seed: Seed,
  body: { occurredAt: Date; sentAt?: Date; connection?: ConnectionContext },
) {
  return app.inject({
    method: 'POST',
    url: `/agent/work-orders/${seed.workOrderId}/actions`,
    headers: { ...(await appAuthHeader(appDb.db, seed.agentId)), 'x-tenant-id': seed.tenantId },
    payload: {
      clientActionId: randomUUID(),
      action: 'complete',
      occurredAt: body.occurredAt.toISOString(),
      ...(body.sentAt ? { sentAt: body.sentAt.toISOString() } : {}),
      note: 'Tapado',
      photoKeys: [await uploadPhoto(seed.tenantId)],
      connection: body.connection ?? offline,
    },
  });
}

async function lastEvent(workOrderId: string) {
  const [event] = await owner.db
    .select()
    .from(statusEvents)
    .where(
      and(eq(statusEvents.workOrderId, workOrderId), eq(statusEvents.toStatus, 'awaiting_review')),
    )
    .orderBy(desc(statusEvents.createdAt))
    .limit(1);
  return event!;
}

async function completedAt(workOrderId: string) {
  const [row] = await owner.db
    .select({ completedAt: workOrders.completedAt })
    .from(workOrders)
    .where(eq(workOrders.id, workOrderId));
  return row!.completedAt!;
}

const panelGet = async (url: string, seed: Seed) =>
  app.inject({
    method: 'GET',
    url,
    headers: await panelAuthHeader(appDb.db, seed.adminId, seed.tenantId),
  });

describe('hora do campo (#22)', () => {
  it('relógio 3h atrasado: grava a hora real do trabalho, também em completed_at', async () => {
    const seed = await seedExecution();
    const realDoneAt = Date.now() - 9 * HOUR;
    // O aparelho marca 3h a menos que a hora real, na ação e no envio.
    const res = await complete(seed, {
      occurredAt: new Date(realDoneAt - 3 * HOUR),
      sentAt: new Date(Date.now() - 3 * HOUR),
    });
    expect(res.statusCode).toBe(200);

    const event = await lastEvent(seed.workOrderId);
    expect(Math.abs(event.occurredAt!.getTime() - realDoneAt)).toBeLessThan(5_000);
    expect(event.createdAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await completedAt(seed.workOrderId)).getTime()).toBe(event.occurredAt!.getTime());
    expect(event.connection).toMatchObject({
      sentOffline: true,
      fieldTimeAdjusted: false,
      deviceOccurredAt: new Date(realDoneAt - 3 * HOUR).toISOString(),
    });
    const skewMs = (event.connection as { skewMs: number }).skewMs;
    expect(Math.abs(skewMs - 3 * HOUR)).toBeLessThan(5_000);
  });

  it('hora no futuro: vale a chegada, com a marca', async () => {
    const seed = await seedExecution();
    const res = await complete(seed, { occurredAt: new Date(Date.now() + HOUR) });
    expect(res.statusCode).toBe(200);
    const event = await lastEvent(seed.workOrderId);
    expect(event.occurredAt!.getTime()).toBe(event.createdAt.getTime());
    expect(event.connection).toMatchObject({ fieldTimeAdjusted: true, skewMs: null });
  });

  it('hora antes do evento anterior: vale a chegada, com a marca', async () => {
    const seed = await seedExecution(2);
    const res = await complete(seed, {
      occurredAt: new Date(Date.now() - 5 * HOUR),
      sentAt: new Date(),
    });
    expect(res.statusCode).toBe(200);
    const event = await lastEvent(seed.workOrderId);
    expect(event.occurredAt!.getTime()).toBe(event.createdAt.getTime());
    expect(event.connection).toMatchObject({ fieldTimeAdjusted: true });
  });

  it('mudar só o prazo depois da ação não conta como evento anterior', async () => {
    const seed = await seedExecution();
    // O gestor muda o prazo há 2h (mesmo status); o agente tinha concluído há 5h, sem internet.
    await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx.insert(statusEvents).values({
        tenantId: seed.tenantId,
        occurrenceId: seed.occurrenceId,
        workOrderId: seed.workOrderId,
        fromStatus: 'in_execution',
        toStatus: 'in_execution',
        actorUserId: seed.adminId,
        createdAt: new Date(Date.now() - 2 * HOUR),
      }),
    );
    const doneAt = new Date(Date.now() - 5 * HOUR);
    const res = await complete(seed, { occurredAt: doneAt, sentAt: new Date() });
    expect(res.statusCode).toBe(200);
    const event = await lastEvent(seed.workOrderId);
    expect(event.connection).toMatchObject({ fieldTimeAdjusted: false });
    expect(Math.abs(event.occurredAt!.getTime() - doneAt.getTime())).toBeLessThan(5_000);
  });

  it('app antigo, sem sentAt: vale occurredAt como veio', async () => {
    const seed = await seedExecution();
    const doneAt = new Date(Date.now() - 4 * HOUR);
    const res = await complete(seed, { occurredAt: doneAt });
    expect(res.statusCode).toBe(200);
    const event = await lastEvent(seed.workOrderId);
    expect(event.occurredAt!.toISOString()).toBe(doneAt.toISOString());
    expect(event.connection).toMatchObject({ skewMs: null, deviceSentAt: null });
    expect((await completedAt(seed.workOrderId)).toISOString()).toBe(doneAt.toISOString());
  });

  it('o painel mostra a hora do campo, com o selo "Registrado sem internet"', async () => {
    const seed = await seedExecution();
    // Outra atividade concluída na hora, há 1h: chegou antes, mas foi feita depois.
    const online = await fx.seedReview(seed, {
      teamId: seed.teamId,
      at: metersNorth(CENTER, 400),
      hoursAgo: 1,
    });
    const doneAt = Date.now() - 9 * HOUR;
    await complete(seed, { occurredAt: new Date(doneAt), sentAt: new Date() });

    const queue = workQueueResponseSchema.parse((await panelGet('/panel/reviews', seed)).json());
    // A fila ordena pela abertura (#49); a espera de cada atividade vem da hora do campo.
    expect(queue.items.map((item) => item.workOrderId).toSorted()).toEqual(
      [seed.workOrderId, online.workOrderId].toSorted(),
    );
    const offlineItem = queue.items.find((item) => item.workOrderId === seed.workOrderId)!;
    const onTimeItem = queue.items.find((item) => item.workOrderId === online.workOrderId)!;
    expect(Math.abs(new Date(offlineItem.statusSince).getTime() - doneAt)).toBeLessThan(5_000);
    expect(offlineItem.statusSince < onTimeItem.statusSince).toBe(true);

    const detail = reviewDetailSchema.parse(
      (await panelGet(`/panel/reviews/${seed.workOrderId}`, seed)).json(),
    );
    expect(Math.abs(new Date(detail.eventAt).getTime() - doneAt)).toBeLessThan(5_000);
    expect(detail.offline).toMatchObject({ fieldTimeAdjusted: false });
    expect(new Date(detail.offline!.receivedAt).getTime()).toBeGreaterThan(Date.now() - 60_000);

    // A concluída com internet não tem selo.
    const onlineDetail = reviewDetailSchema.parse(
      (await panelGet(`/panel/reviews/${online.workOrderId}`, seed)).json(),
    );
    expect(onlineDetail.offline).toBeNull();

    const occurrence = occurrenceDetailSchema.parse(
      (await panelGet(`/panel/occurrences/${seed.occurrenceId}`, seed)).json(),
    );
    expect(occurrence.activeWorkOrder?.offline).toMatchObject({ fieldTimeAdjusted: false });
    expect(
      Math.abs(new Date(occurrence.activeWorkOrder!.statusSince).getTime() - doneAt),
    ).toBeLessThan(5_000);
  });

  it('enviado com internet não ganha selo, mas grava a hora do campo', async () => {
    const seed = await seedExecution();
    const res = await complete(seed, {
      occurredAt: new Date(),
      sentAt: new Date(),
      connection: { ...offline, sentOffline: false },
    });
    expect(res.statusCode).toBe(200);
    const detail = reviewDetailSchema.parse(
      (await panelGet(`/panel/reviews/${seed.workOrderId}`, seed)).json(),
    );
    expect(detail.offline).toBeNull();
    expect((await lastEvent(seed.workOrderId)).occurredAt).not.toBeNull();
  });
});

describe('detalhe do agente', () => {
  it('as fotos do relato trazem o id estável, para o app guardar sem internet', async () => {
    const seed = await seedExecution();
    const [request] = await owner.db
      .select({ id: schema.requests.id })
      .from(schema.requests)
      .where(eq(schema.requests.occurrenceId, seed.occurrenceId));
    await fx.addReportPhoto(seed.tenantId, { requestId: request!.id, uploadedBy: seed.citizenId });

    const res = await app.inject({
      method: 'GET',
      url: `/agent/work-orders/${seed.workOrderId}`,
      headers: { ...(await appAuthHeader(appDb.db, seed.agentId)), 'x-tenant-id': seed.tenantId },
    });
    expect(res.statusCode).toBe(200);
    const detail = agentWorkOrderDetailSchema.parse(res.json());
    expect(detail.photos).toHaveLength(1);
    expect(detail.photos[0]!.id).toMatch(/^[0-9a-f-]{36}$/);
  });
});
