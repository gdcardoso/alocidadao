import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  fieldReportDismissResultSchema,
  occurrenceDetailSchema,
  reviewDetailSchema,
  type ConnectionContext,
  type GeoPoint,
} from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createStorage, newPhotoKey } from '../storage/s3.js';
import { testStorageConfig } from '../storage/test-fixtures.js';
import { panelAuthHeader } from '../test/panel.js';
import { metersNorth, panelFixtures } from '../test/panel-fixtures.js';
import { appAuthHeader, testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import { addDays, todayInSaoPaulo } from './occurrences.js';

// Registro de campo (#22): a ação do agente chega quando a atividade já mudou. O servidor guarda
// o trabalho (registro, fotos, hora), responde 409 com o id, avisa o gestor e o painel dispensa.

const { fieldReports, panelNotifications, photos, staffAuditEvents, clientActions } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);
const storage = createStorage(testStorageConfig);
const CENTER: GeoPoint = { lat: -23.4, lng: -47.4 };

const offline: ConnectionContext = {
  networkType: 'none',
  cellularGeneration: null,
  apiLatencyMs: null,
  uploadDurationMs: null,
  sentOffline: true,
};

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions, storage, devRoutes: true });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

async function uploadPhoto(tenantId: string) {
  const key = newPhotoKey(tenantId);
  const { url, headers } = await storage.presignUpload(key);
  const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(1000) });
  if (!res.ok) throw new Error(`Falha ao enviar a foto de teste: ${res.status}`);
  return key;
}

/** Prefeitura com duas equipes de Obras, admin, gestor de outra secretaria e uma atividade. */
async function seedWork(status: 'assigned' | 'in_execution' = 'in_execution') {
  const seed = await fx.seedPanelTenant();
  const teamId = await fx.addTeam(seed.tenantId, {
    departmentId: seed.worksId,
    name: `Equipe ${randomUUID().slice(0, 6)}`,
  });
  const otherTeamId = await fx.addTeam(seed.tenantId, {
    departmentId: seed.worksId,
    name: `Equipe ${randomUUID().slice(0, 6)}`,
  });
  const adminId = await fx.newAdmin(seed.tenantId);
  const agentId = await fx.addAgent(seed.tenantId, teamId, 'active');
  const otherAgentId = await fx.addAgent(seed.tenantId, otherTeamId, 'active');
  await fx.addAgent(seed.tenantId, otherTeamId, 'active');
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
  const workOrderId = await fx.addWorkOrder(seed.tenantId, { occurrenceId, teamId, status });
  // A atividade nasce antes do trabalho de campo (piso da hora do registro).
  await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
    tx
      .update(schema.workOrders)
      .set({ createdAt: new Date(Date.now() - 6 * 3_600_000) })
      .where(eq(schema.workOrders.id, workOrderId)),
  );
  await fx.addWorkOrderEvent(seed.tenantId, {
    occurrenceId,
    workOrderId,
    toStatus: status,
    at: new Date(Date.now() - 5 * 3_600_000),
  });
  return {
    ...seed,
    teamId,
    otherTeamId,
    adminId,
    agentId,
    otherAgentId,
    occurrenceId,
    workOrderId,
  };
}

type Seed = Awaited<ReturnType<typeof seedWork>>;

const agentHeaders = async (seed: Seed, userId = seed.agentId) => ({
  ...(await appAuthHeader(appDb.db, userId)),
  'x-tenant-id': seed.tenantId,
});

async function act(
  seed: Seed,
  body: Record<string, unknown>,
  options: { workOrderId?: string; userId?: string } = {},
) {
  return app.inject({
    method: 'POST',
    url: `/agent/work-orders/${options.workOrderId ?? seed.workOrderId}/actions`,
    headers: await agentHeaders(seed, options.userId),
    payload: body,
  });
}

async function completeBody(seed: Seed, photoCount = 1) {
  const photoKeys: string[] = [];
  for (let i = 0; i < photoCount; i += 1) photoKeys.push(await uploadPhoto(seed.tenantId));
  return {
    clientActionId: randomUUID(),
    action: 'complete',
    occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
    sentAt: new Date().toISOString(),
    note: 'Buraco tapado com massa fria',
    photoKeys,
    connection: offline,
  };
}

const cancelAsDev = async (seed: Seed) =>
  app.inject({
    method: 'POST',
    url: `/dev/work-orders/${seed.workOrderId}/cancel`,
    headers: await agentHeaders(seed),
  });

const panel = async (
  method: 'GET' | 'POST',
  url: string,
  seed: Seed,
  userId = seed.adminId,
  payload?: object,
) =>
  app.inject({
    method,
    url,
    headers: await panelAuthHeader(appDb.db, userId, seed.tenantId),
    ...(payload ? { payload } : {}),
  });

const reportsOf = (seed: Seed) =>
  withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
    tx.select().from(fieldReports).where(eq(fieldReports.workOrderId, seed.workOrderId)),
  );

describe('registro de campo na ação do agente', () => {
  it('atividade cancelada: guarda registro e fotos, responde 409 com o id e avisa o gestor', async () => {
    const seed = await seedWork();
    expect((await cancelAsDev(seed)).statusCode).toBe(200);

    const body = await completeBody(seed, 2);
    const res = await act(seed, body);
    expect(res.statusCode).toBe(409);
    const answer = res.json();
    expect(answer).toMatchObject({ code: 'work_order_unavailable', status: 'cancelled' });
    expect(answer.fieldReportId).toMatch(/^[0-9a-f-]{36}$/);

    const [report] = await reportsOf(seed);
    expect(report).toMatchObject({
      id: answer.fieldReportId,
      action: 'complete',
      note: 'Buraco tapado com massa fria',
      workOrderStatus: 'cancelled',
      agentUserId: seed.agentId,
      teamId: seed.teamId,
      dismissedAt: null,
    });
    expect(Math.abs(report!.occurredAt.getTime() - (Date.now() - 3_600_000))).toBeLessThan(10_000);
    expect(report!.connection).toMatchObject({ fieldTimeAdjusted: false });

    const stored = await owner.db
      .select()
      .from(photos)
      .where(eq(photos.fieldReportId, answer.fieldReportId));
    expect(stored.map((photo) => photo.storageKey).toSorted()).toEqual(body.photoKeys.toSorted());
    for (const photo of stored) {
      expect(photo).toMatchObject({
        workOrderId: seed.workOrderId,
        review: 'pending',
        purpose: 'completion',
      });
    }

    const bell = await owner.db
      .select({ userId: panelNotifications.userId })
      .from(panelNotifications)
      .where(
        and(
          eq(panelNotifications.occurrenceId, seed.occurrenceId),
          eq(panelNotifications.kind, 'field_report_received'),
        ),
      );
    expect(bell.map((row) => row.userId)).toContain(seed.adminId);
    expect(bell.map((row) => row.userId)).not.toContain(seed.agentId);
  });

  it('repetir o mesmo envio devolve o mesmo 409, sem duplicar registro nem fotos', async () => {
    const seed = await seedWork();
    await cancelAsDev(seed);
    const body = await completeBody(seed);
    const first = await act(seed, body);
    const again = await act(seed, body);
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual(first.json());
    expect(await reportsOf(seed)).toHaveLength(1);
    const [stored] = await owner.db
      .select({ response: clientActions.response })
      .from(clientActions)
      .where(eq(clientActions.id, body.clientActionId));
    expect(stored!.response).toMatchObject({ outcome: 'unavailable', status: 'cancelled' });
  });

  it('atividade reatribuída a outra equipe: o trabalho da equipe antiga vira registro', async () => {
    const seed = await seedWork('assigned');
    const reassign = await panel(
      'POST',
      `/panel/work-orders/${seed.workOrderId}/reassign`,
      seed,
      seed.adminId,
      { teamId: seed.otherTeamId, dueDate: addDays(todayInSaoPaulo(), 2), instructions: null },
    );
    expect(reassign.statusCode).toBe(200);

    // Iniciar não traz trabalho a guardar: só o conflito.
    const start = await act(seed, {
      clientActionId: randomUUID(),
      action: 'start',
      occurredAt: new Date(Date.now() - 2 * 3_600_000).toISOString(),
      photoKeys: [],
      connection: offline,
    });
    expect(start.statusCode).toBe(409);
    expect(start.json().fieldReportId).toBeUndefined();

    const res = await act(seed, {
      clientActionId: randomUUID(),
      action: 'report_impediment',
      occurredAt: new Date(Date.now() - 3_600_000).toISOString(),
      note: 'Rua bloqueada pela feira',
      impedimentReason: 'inaccessible',
      photoKeys: [await uploadPhoto(seed.tenantId)],
      connection: offline,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ status: 'cancelled' });
    const [report] = await reportsOf(seed);
    expect(report).toMatchObject({
      action: 'report_impediment',
      impedimentReason: 'inaccessible',
      workOrderStatus: 'cancelled',
    });
    const [photo] = await owner.db
      .select()
      .from(photos)
      .where(eq(photos.fieldReportId, report!.id));
    expect(photo).toMatchObject({ purpose: 'impediment' });
  });

  it('agente de outra equipe continua 404, sem registro', async () => {
    const seed = await seedWork();
    await cancelAsDev(seed);
    const res = await act(seed, await completeBody(seed), { userId: seed.otherAgentId });
    expect(res.statusCode).toBe(404);
    expect(await reportsOf(seed)).toHaveLength(0);
  });
});

describe('hora do registro de campo', () => {
  it('relógio que cai antes da criação da atividade vale a chegada, com a marca', async () => {
    const seed = await seedWork();
    await cancelAsDev(seed);
    const body = await completeBody(seed);
    // App antigo (sem sentAt) com o relógio um dia atrasado.
    const { sentAt: _omit, ...old } = body;
    const res = await act(seed, {
      ...old,
      occurredAt: new Date(Date.now() - 86_400_000).toISOString(),
    });
    expect(res.statusCode).toBe(409);
    const [report] = await reportsOf(seed);
    expect(report!.connection).toMatchObject({ fieldTimeAdjusted: true });
    expect(report!.occurredAt.getTime()).toBeGreaterThan(Date.now() - 60_000);
    // O painel mostra a marca no registro (QA, BUG-01).
    const panelView = occurrenceDetailSchema.parse(
      (await panel('GET', `/panel/occurrences/${seed.occurrenceId}`, seed)).json(),
    );
    expect(panelView.fieldReports[0]).toMatchObject({ fieldTimeAdjusted: true });
  });
});

describe('registro de campo no painel', () => {
  it('a ocorrência traz os registros não dispensados, com fotos, agente e equipe', async () => {
    const seed = await seedWork();
    await cancelAsDev(seed);
    const answer = (await act(seed, await completeBody(seed))).json();

    const res = await panel('GET', `/panel/occurrences/${seed.occurrenceId}`, seed);
    expect(res.statusCode).toBe(200);
    const detail = occurrenceDetailSchema.parse(res.json());
    expect(detail.fieldReports).toHaveLength(1);
    expect(detail.fieldReports[0]).toMatchObject({
      id: answer.fieldReportId,
      workOrderId: seed.workOrderId,
      action: 'complete',
      note: 'Buraco tapado com massa fria',
      agentName: 'Agente de Campo',
      workOrderStatus: 'cancelled',
      fieldTimeAdjusted: false,
    });
    expect(detail.fieldReports[0]!.photos).toHaveLength(1);
    expect(detail.fieldReports[0]!.photos[0]!.url).toContain('/uploads/');
  });

  it('dispensar: fora do alcance é 404; repetir devolve a mesma dispensa; some da ocorrência', async () => {
    const seed = await seedWork();
    await cancelAsDev(seed);
    const { fieldReportId } = (await act(seed, await completeBody(seed))).json();
    const url = `/panel/field-reports/${fieldReportId}/dismiss`;

    const outsider = await fx.newManager(seed.tenantId, [seed.lightsId], 'Gestor Iluminação');
    expect((await panel('POST', url, seed, outsider)).statusCode).toBe(404);
    expect(
      (await panel('POST', `/panel/field-reports/${randomUUID()}/dismiss`, seed)).json(),
    ).toEqual({ code: 'field_report_not_found' });

    const first = await panel('POST', url, seed);
    expect(first.statusCode).toBe(200);
    const dismissed = fieldReportDismissResultSchema.parse(first.json());
    const again = await panel('POST', url, seed);
    expect(again.json()).toEqual(dismissed);
    const [report] = await reportsOf(seed);
    expect(report).toMatchObject({ dismissedBy: seed.adminId });

    const detail = occurrenceDetailSchema.parse(
      (await panel('GET', `/panel/occurrences/${seed.occurrenceId}`, seed)).json(),
    );
    expect(detail.fieldReports).toEqual([]);
  });

  it('modo suporte: dispensar grava uma auditoria; repetir não grava outra', async () => {
    const seed = await seedWork();
    await cancelAsDev(seed);
    const { fieldReportId } = (await act(seed, await completeBody(seed))).json();
    const supportId = await fx.newStaff('support');
    const url = `/panel/field-reports/${fieldReportId}/dismiss`;
    expect((await panel('POST', url, seed, supportId)).statusCode).toBe(200);
    expect((await panel('POST', url, seed, supportId)).statusCode).toBe(200);

    const audit = await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx.select().from(staffAuditEvents).where(eq(staffAuditEvents.tenantId, seed.tenantId)),
    );
    const dismissals = audit.filter((event) => event.action === 'field_report.dismiss');
    expect(dismissals).toHaveLength(1);
    expect(dismissals[0]).toMatchObject({
      staffUserId: supportId,
      targetType: 'field_report',
      targetId: fieldReportId,
    });
  });
});

describe('fotos do registro fora da revisão', () => {
  it('revisão não mostra, publicar não aceita nem descarta as fotos do registro', async () => {
    const seed = await seedWork();
    // O colega concluiu primeiro (com internet); a conclusão do agente chega depois, offline.
    const review = await fx.seedReview(seed, {
      teamId: seed.teamId,
      at: metersNorth(CENTER, 300),
      photoCount: 1,
    });
    const late = await act(seed, await completeBody(seed), { workOrderId: review.workOrderId });
    expect(late.statusCode).toBe(409);
    expect(late.json()).toMatchObject({ status: 'awaiting_review' });
    const [reportPhoto] = await owner.db
      .select({ id: photos.id })
      .from(photos)
      .where(eq(photos.fieldReportId, late.json().fieldReportId));

    const detail = reviewDetailSchema.parse(
      (await panel('GET', `/panel/reviews/${review.workOrderId}`, seed)).json(),
    );
    expect(detail.pendingPhotos.map((photo) => photo.id)).toEqual(review.photoIds);

    // Pedir ajuste também não descarta foto do registro.
    const rework = await panel(
      'POST',
      `/panel/work-orders/${review.workOrderId}/rework`,
      seed,
      seed.adminId,
      {
        reasons: ['new_photos'],
        discardedPhotoIds: [reportPhoto!.id],
        message: 'Mandar fotos mais nítidas do reparo.',
      },
    );
    expect(rework.statusCode).toBe(422);
    expect(rework.json()).toEqual({ code: 'photo_not_found' });

    const publishUrl = `/panel/work-orders/${review.workOrderId}/publish`;
    const refused = await panel('POST', publishUrl, seed, seed.adminId, {
      publicNote: 'Buraco tapado pela equipe.',
      publishedPhotoIds: [reportPhoto!.id],
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ code: 'photo_not_found' });

    const published = await panel('POST', publishUrl, seed, seed.adminId, {
      publicNote: 'Buraco tapado pela equipe.',
      publishedPhotoIds: review.photoIds,
    });
    expect(published.statusCode).toBe(200);
    const [after] = await owner.db
      .select({ review: photos.review })
      .from(photos)
      .where(eq(photos.id, reportPhoto!.id));
    expect(after!.review).toBe('pending');
  });
});
