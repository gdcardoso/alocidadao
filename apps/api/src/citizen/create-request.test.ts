import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase, geoPoint, schema, withContext } from '@alocidadao/db';
import { DEMO_UNSERVED_CENTER, seedDev } from '@alocidadao/db/seed';
import type {
  ConnectionContext,
  CreateRequestInput,
  CreateRequestResponse,
  GeoPoint,
  OccurrenceStatus,
} from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createStorage, newRequestPhotoKey } from '../storage/s3.js';
import { testStorageConfig } from '../storage/test-fixtures.js';
import { panelAuthHeader } from '../test/panel.js';
import { appAuthHeader, TEST_AUTH_SECRET, testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const {
  users,
  tenants,
  departments,
  categories,
  occurrences,
  requests,
  photos,
  statusEvents,
  clientActions,
} = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const storage = createStorage(testStorageConfig);

/** Centro da prefeitura demo (o mesmo do seed). */
const DEMO_CENTER: GeoPoint = { lat: -16.6799, lng: -49.255 };

const connection: ConnectionContext = {
  networkType: 'cellular',
  cellularGeneration: '4g',
  apiLatencyMs: 120,
  uploadDurationMs: 800,
  sentOffline: false,
};

let app: Awaited<ReturnType<typeof buildApp>>;
let demoTenantId: string;
let managerId: string;
let categoryId: string;
let citizenId: string;
let headers: Record<string, string>;

const newPhone = () => `+55319${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;

async function createCitizen() {
  const [user] = await owner.db
    .insert(users)
    .values({ name: 'Cidadã de teste', phone: newPhone() })
    .returning({ id: users.id });
  return user!.id;
}

/** Envia uma foto de teste ao MinIO no prefixo do usuário e devolve a chave. */
async function uploadPhoto(userId = citizenId) {
  const key = newRequestPhotoKey(TEST_AUTH_SECRET, userId);
  const { url, headers: putHeaders } = await storage.presignUpload(key);
  const res = await fetch(url, { method: 'PUT', headers: putHeaders, body: new Uint8Array(500) });
  if (!res.ok) throw new Error(`Falha ao enviar a foto de teste: ${res.status}`);
  return key;
}

/** Ponto aleatório dentro da prefeitura demo, longe do centro, para não cruzar com o seed. */
function randomDemoPoint(): GeoPoint {
  return {
    lat: DEMO_CENTER.lat - 0.03 + randomInt(0, 1000) / 100_000,
    lng: DEMO_CENTER.lng - 0.03 + randomInt(0, 1000) / 100_000,
  };
}

async function body(overrides: Partial<CreateRequestInput> = {}): Promise<CreateRequestInput> {
  const point = overrides.location ?? randomDemoPoint();
  return {
    clientActionId: randomUUID(),
    categoryId,
    description: 'Buraco grande na frente do número 120',
    occurredAt: '2026-10-20T13:45:00.000Z',
    gpsLocation: { lat: point.lat + 0.0002, lng: point.lng },
    location: point,
    address: 'Rua das Flores, 120',
    photoKeys: overrides.photoKeys ?? [await uploadPhoto()],
    connection,
    ...overrides,
  };
}

const post = (payload: object, as: Record<string, string> = headers) =>
  app.inject({ method: 'POST', url: '/citizen/requests', headers: as, payload });

/** Cria uma ocorrência com o status pedido na prefeitura demo (dono: ignora o RLS). */
async function createOccurrence(status: OccurrenceStatus, point = randomDemoPoint()) {
  return withContext(owner.db, { tenantId: demoTenantId }, async (tx) => {
    const [occurrence] = await tx
      .insert(occurrences)
      .values({ tenantId: demoTenantId, categoryId, location: geoPoint(point), status })
      .returning({ id: occurrences.id });
    return occurrence!.id;
  });
}

beforeAll(async () => {
  const seeded = await seedDev(owner.db);
  demoTenantId = seeded.tenantId;
  managerId = seeded.managerId;
  const [category] = await owner.db
    .select({ id: categories.id })
    .from(categories)
    .where(and(eq(categories.tenantId, demoTenantId), eq(categories.name, 'Pavimentação e Vias')));
  categoryId = category!.id;
  citizenId = await createCitizen();
  headers = await appAuthHeader(appDb.db, citizenId);
  app = await buildApp({
    storage: createStorage(testStorageConfig),
    database: appDb.db,
    auth: testAuthOptions,
  });
});

afterAll(async () => {
  await app.close();
  await appDb.pool.end();
  await owner.pool.end();
});

describe('POST /citizen/requests', () => {
  it('creates request and a new triage occurrence', async () => {
    const input = await body();
    const res = await post(input);
    expect(res.statusCode).toBe(201);
    const created = res.json<CreateRequestResponse>();
    expect(created.protocol).toMatch(/^[0-9]{4}-[0-9]{6}$/);
    expect(created.status).toBe('open');
    expect(created.duplicate).toBe(false);

    const [request] = await owner.db
      .select()
      .from(requests)
      .where(eq(requests.id, created.requestId));
    expect(request).toMatchObject({
      tenantId: demoTenantId,
      citizenId,
      categoryId,
      status: 'open',
      protocol: created.protocol,
      description: input.description,
      address: input.address,
    });
    expect(request!.location).toEqual({ x: input.location.lng, y: input.location.lat });
    expect(request!.gpsLocation).toEqual({ x: input.gpsLocation.lng, y: input.gpsLocation.lat });
    expect(request!.createdAt.toISOString()).toBe(input.occurredAt);
    expect(request!.statusChangedAt.toISOString()).toBe(input.occurredAt);

    const [occurrence] = await owner.db
      .select()
      .from(occurrences)
      .where(eq(occurrences.id, request!.occurrenceId));
    expect(occurrence).toMatchObject({ status: 'triage', categoryId, tenantId: demoTenantId });
    expect(occurrence!.location).toEqual({ x: input.location.lng, y: input.location.lat });

    const stored = await owner.db
      .select()
      .from(photos)
      .where(eq(photos.requestId, created.requestId));
    expect(stored).toHaveLength(1);
    expect(stored[0]).toMatchObject({
      storageKey: input.photoKeys[0],
      uploadedBy: citizenId,
      review: null,
      purpose: 'report',
    });

    const events = await owner.db
      .select()
      .from(statusEvents)
      .where(eq(statusEvents.requestId, created.requestId));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      occurrenceId: request!.occurrenceId,
      toStatus: 'open',
      actorUserId: citizenId,
      connection,
    });

    const [action] = await owner.db
      .select()
      .from(clientActions)
      .where(eq(clientActions.id, input.clientActionId));
    expect(action).toMatchObject({
      tenantId: demoTenantId,
      userId: citizenId,
      kind: 'create_request',
      targetId: created.requestId,
    });
  });

  it('the panel history opens with the citizen opening (opening citizen)', async () => {
    const res = await post(await body());
    expect(res.statusCode).toBe(201);
    const [request] = await owner.db
      .select({ occurrenceId: requests.occurrenceId })
      .from(requests)
      .where(eq(requests.id, res.json<CreateRequestResponse>().requestId));
    const workflow = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${request!.occurrenceId}/workflow`,
      headers: await panelAuthHeader(appDb.db, managerId, demoTenantId),
    });
    expect(workflow.statusCode).toBe(200);
    const { history } = workflow.json<{
      history: { eventKind: string; opening: string | null; actorName: string | null }[];
    }>();
    expect(history).toEqual([
      expect.objectContaining({
        eventKind: 'enter',
        opening: 'citizen',
        // O nome do cidadão não chega ao painel (RLS); a abertura vem de quem relatou.
        actorName: null,
      }),
    ]);
  });

  describe('device of the submission', () => {
    const device = {
      platform: 'android' as const,
      appVersion: '1.0.0',
      osVersion: '16',
      manufacturer: 'samsung',
      model: 'SM-S908E',
    };
    const storedDevice = async (requestId: string) =>
      (await owner.db.select().from(requests).where(eq(requests.id, requestId)))[0]!.device;

    it('stores the device of the submission', async () => {
      const res = await post({ ...(await body()), device });
      expect(res.statusCode).toBe(201);
      expect(await storedDevice(res.json<CreateRequestResponse>().requestId)).toEqual(device);
    });

    it('request without device (old app) is created with null device', async () => {
      const res = await post(await body());
      expect(res.statusCode).toBe(201);
      expect(await storedDevice(res.json<CreateRequestResponse>().requestId)).toBeNull();
    });

    it('a repeated submission keeps the first device', async () => {
      const input = { ...(await body()), device };
      const first = await post(input);
      expect(first.statusCode).toBe(201);
      const again = await post({ ...input, device: { ...device, model: 'Outro' } });
      expect(again.json<CreateRequestResponse>().duplicate).toBe(true);
      expect(await storedDevice(first.json<CreateRequestResponse>().requestId)).toEqual(device);
    });
  });

  it('supporting an in_progress occurrence starts in_progress', async () => {
    const point = randomDemoPoint();
    const occurrenceId = await createOccurrence('in_progress', point);
    const res = await post(await body({ location: point, occurrenceId }));
    expect(res.statusCode).toBe(201);
    const created = res.json<CreateRequestResponse>();
    expect(created.status).toBe('in_progress');

    const [request] = await owner.db
      .select()
      .from(requests)
      .where(eq(requests.id, created.requestId));
    expect(request!.occurrenceId).toBe(occurrenceId);
    expect(request!.status).toBe('in_progress');
    const [occurrence] = await owner.db
      .select({ status: occurrences.status })
      .from(occurrences)
      .where(eq(occurrences.id, occurrenceId));
    expect(occurrence!.status).toBe('in_progress');
  });

  it('supporting a pending occurrence starts pending; the old app reads in_progress (#14)', async () => {
    const occurrenceId = await createOccurrence('pending_utility');
    const note = 'Vazamento na rede. Protocolo aberto na concessionária.';
    await withContext(owner.db, { tenantId: demoTenantId }, (tx) =>
      tx.insert(statusEvents).values({
        tenantId: demoTenantId,
        occurrenceId,
        fromStatus: 'triage',
        toStatus: 'pending_utility',
        comment: note,
      }),
    );
    const legacy = await post(await body({ occurrenceId }));
    expect(legacy.statusCode).toBe(201);
    const legacyCreated = legacy.json<CreateRequestResponse>();
    expect(legacyCreated.status).toBe('in_progress');
    const [stored] = await owner.db
      .select({ status: requests.status })
      .from(requests)
      .where(eq(requests.id, legacyCreated.requestId));
    expect(stored!.status).toBe('pending_utility');
    // Quem relata depois também vê a observação do gestor no histórico.
    const [event] = await owner.db
      .select({ comment: statusEvents.comment })
      .from(statusEvents)
      .where(eq(statusEvents.requestId, legacyCreated.requestId));
    expect(event!.comment).toBe(note);

    const current = await post(await body({ occurrenceId }), {
      ...headers,
      'x-client-features': 'pending-utility',
    });
    expect(current.statusCode).toBe(201);
    expect(current.json<CreateRequestResponse>().status).toBe('pending_utility');
  });

  it('supporting a triage occurrence starts open', async () => {
    const occurrenceId = await createOccurrence('triage');
    const res = await post(await body({ occurrenceId }));
    expect(res.statusCode).toBe(201);
    expect(res.json<CreateRequestResponse>().status).toBe('open');
  });

  it('supporting a closed occurrence is 409', async () => {
    const occurrenceId = await createOccurrence('completed');
    const input = await body({ occurrenceId });
    const res = await post(input);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'occurrence_unavailable' });
    const rows = await owner.db
      .select()
      .from(clientActions)
      .where(eq(clientActions.id, input.clientActionId));
    expect(rows).toHaveLength(0);
  });

  it('supporting an occurrence of another category is 409', async () => {
    const occurrenceId = await createOccurrence('triage');
    const [other] = await owner.db
      .select({ id: categories.id })
      .from(categories)
      .where(and(eq(categories.tenantId, demoTenantId), eq(categories.name, 'Iluminação Pública')));
    const res = await post(await body({ occurrenceId, categoryId: other!.id }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'occurrence_unavailable' });
  });

  it('resending the same clientActionId returns the first request', async () => {
    const input = await body();
    const first = await post(input);
    expect(first.statusCode).toBe(201);
    const second = await post(input);
    expect(second.statusCode).toBe(200);
    expect(second.json()).toEqual({ ...first.json(), duplicate: true });

    const rows = await owner.db
      .select()
      .from(requests)
      .where(eq(requests.id, first.json<CreateRequestResponse>().requestId));
    expect(rows).toHaveLength(1);
    const actions = await owner.db
      .select()
      .from(clientActions)
      .where(eq(clientActions.id, input.clientActionId));
    expect(actions).toHaveLength(1);
  });

  it('replay wins even when the category was deactivated since', async () => {
    const [department] = await owner.db
      .select({ id: departments.id })
      .from(departments)
      .where(eq(departments.tenantId, demoTenantId))
      .limit(1);
    const [temporary] = await owner.db
      .insert(categories)
      .values({
        tenantId: demoTenantId,
        departmentId: department!.id,
        name: `Temporária ${randomUUID()}`,
      })
      .returning({ id: categories.id });
    const input = await body({ categoryId: temporary!.id });
    const first = await post(input);
    expect(first.statusCode).toBe(201);
    await owner.db
      .update(categories)
      .set({ active: false })
      .where(eq(categories.id, temporary!.id));
    const second = await post(input);
    expect(second.statusCode).toBe(200);
    expect(second.json<CreateRequestResponse>().duplicate).toBe(true);
  });

  it('same clientActionId from another user is 409 client_action_conflict', async () => {
    const input = await body();
    expect((await post(input)).statusCode).toBe(201);
    const otherId = await createCitizen();
    const otherHeaders = await appAuthHeader(appDb.db, otherId);
    const res = await post({ ...input, photoKeys: [await uploadPhoto(otherId)] }, otherHeaders);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'client_action_conflict' });
  });

  it('photo key already used is 409 photo_already_used', async () => {
    const input = await body();
    expect((await post(input)).statusCode).toBe(201);
    const res = await post(await body({ photoKeys: input.photoKeys }));
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'photo_already_used' });
  });

  it('create request outside served tenants is 422 municipality_not_served', async () => {
    const res = await post(await body({ location: DEMO_UNSERVED_CENTER }));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({
      code: 'municipality_not_served',
      municipality: { ibgeCode: '5220454', name: 'Senador Canedo', state: 'GO' },
    });
  });

  it('category from another tenant is 422 category_unavailable', async () => {
    const [tenant] = await owner.db
      .insert(tenants)
      .values({
        name: 'Município Outro',
        displayName: 'Prefeitura Outra',
        city: 'Outra',
        state: 'MG',
        ibgeCode: `98${String(randomInt(0, 100_000)).padStart(5, '0')}`,
        status: 'active',
      })
      .returning({ id: tenants.id });
    const [department] = await owner.db
      .insert(departments)
      .values({ tenantId: tenant!.id, name: 'Obras' })
      .returning({ id: departments.id });
    const [foreign] = await owner.db
      .insert(categories)
      .values({ tenantId: tenant!.id, departmentId: department!.id, name: 'Buraco na via' })
      .returning({ id: categories.id });

    const res = await post(await body({ categoryId: foreign!.id }));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'category_unavailable' });
  });

  it('photo key of another user is 422 photo_missing', async () => {
    const otherId = await createCitizen();
    const res = await post(await body({ photoKeys: [await uploadPhoto(otherId)] }));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'photo_missing' });
  });

  it('photo key not uploaded is 422 photo_missing', async () => {
    const res = await post(
      await body({ photoKeys: [newRequestPhotoKey(TEST_AUTH_SECRET, citizenId)] }),
    );
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'photo_missing' });
  });

  it('location more than 200 m from GPS is 400', async () => {
    const point = randomDemoPoint();
    const res = await post(
      await body({ location: point, gpsLocation: { lat: point.lat + 0.003, lng: point.lng } }),
    );
    expect(res.statusCode).toBe(400);
  });

  it('empty description is stored as empty text', async () => {
    const input = await body();
    delete input.description;
    const res = await post(input);
    expect(res.statusCode).toBe(201);
    const [request] = await owner.db
      .select({ description: requests.description })
      .from(requests)
      .where(eq(requests.id, res.json<CreateRequestResponse>().requestId));
    expect(request!.description).toBe('');
  });

  it('responds 503 when storage is not configured', async () => {
    const bare = await buildApp({ database: appDb.db, auth: testAuthOptions });
    const res = await bare.inject({
      method: 'POST',
      url: '/citizen/requests',
      headers,
      payload: await body(),
    });
    await bare.close();
    expect(res.statusCode).toBe(503);
    expect(res.json()).toEqual({ code: 'storage_not_configured' });
  });
});

describe('respostas às perguntas da categoria (#11)', () => {
  const pista = { id: randomUUID(), text: 'O buraco está no meio da pista?', risk: true };
  const sinal = { id: randomUUID(), text: 'Tem sinalização no local?', risk: false };

  const setQuestions = (questions: (typeof pista)[]) =>
    owner.db
      .update(categories)
      .set({ extraFields: questions })
      .where(eq(categories.id, categoryId));

  const storedRequest = async (requestId: string) => {
    const [row] = await owner.db
      .select({ extra: requests.extra, hasRisk: requests.hasRisk })
      .from(requests)
      .where(eq(requests.id, requestId));
    return row!;
  };

  beforeAll(async () => {
    await setQuestions([pista, sinal]);
  });

  afterAll(async () => {
    await setQuestions([]);
  });

  it('grava o snapshot na ordem das perguntas e marca o risco', async () => {
    const res = await post(
      await body({
        answers: [
          { questionId: sinal.id, answer: false },
          { questionId: pista.id, answer: true },
        ],
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    const stored = await storedRequest(res.json<CreateRequestResponse>().requestId);
    expect(stored.extra).toEqual({
      answers: [
        { questionId: pista.id, text: pista.text, risk: true, answer: true },
        { questionId: sinal.id, text: sinal.text, risk: false, answer: false },
      ],
    });
    expect(stored.hasRisk).toBe(true);
  });

  it('"Não" na pergunta de risco não marca risco', async () => {
    const res = await post(
      await body({
        answers: [
          { questionId: pista.id, answer: false },
          { questionId: sinal.id, answer: true },
        ],
      }),
    );
    expect(res.statusCode).toBe(201);
    expect((await storedRequest(res.json<CreateRequestResponse>().requestId)).hasRisk).toBe(false);
  });

  it('aceita sem respostas (app antigo) e grava answers nulo', async () => {
    const res = await post(await body());
    expect(res.statusCode).toBe(201);
    const stored = await storedRequest(res.json<CreateRequestResponse>().requestId);
    expect(stored.extra).toEqual({ answers: null });
    expect(stored.hasRisk).toBe(false);
  });

  it('resposta faltando, repetida ou de pergunta desconhecida é 422 invalid_answers', async () => {
    const invalid = [
      [{ questionId: pista.id, answer: true }],
      [
        { questionId: pista.id, answer: true },
        { questionId: pista.id, answer: false },
      ],
      [
        { questionId: pista.id, answer: true },
        { questionId: sinal.id, answer: true },
        { questionId: randomUUID(), answer: true },
      ],
    ];
    for (const answers of invalid) {
      const input = await body({ answers });
      const res = await post(input);
      expect(res.statusCode, JSON.stringify(answers)).toBe(422);
      expect(res.json()).toEqual({ code: 'invalid_answers' });
      const created = await owner.db
        .select({ id: clientActions.id })
        .from(clientActions)
        .where(eq(clientActions.id, input.clientActionId));
      expect(created).toEqual([]);
    }
  });

  it('repetir um envio já gravado depois de as perguntas mudarem é 200 duplicate, não 422', async () => {
    const input = await body({
      answers: [
        { questionId: pista.id, answer: true },
        { questionId: sinal.id, answer: false },
      ],
    });
    expect((await post(input)).statusCode).toBe(201);
    await setQuestions([sinal, { id: randomUUID(), text: 'Pergunta nova?', risk: false }]);
    try {
      const again = await post(input);
      expect(again.statusCode, again.body).toBe(200);
      expect(again.json<CreateRequestResponse>().duplicate).toBe(true);
    } finally {
      await setQuestions([pista, sinal]);
    }
  });

  it('editar a pergunta depois não muda a solicitação antiga', async () => {
    const res = await post(
      await body({
        answers: [
          { questionId: pista.id, answer: true },
          { questionId: sinal.id, answer: true },
        ],
      }),
    );
    const { requestId } = res.json<CreateRequestResponse>();
    await setQuestions([{ ...pista, text: 'Texto novo da pergunta?', risk: false }, sinal]);
    try {
      const stored = await storedRequest(requestId);
      expect(stored.extra.answers?.[0]).toMatchObject({ text: pista.text, risk: true });
      expect(stored.hasRisk).toBe(true);
    } finally {
      await setQuestions([pista, sinal]);
    }
  });

  it('apoiar uma ocorrência existente guarda as respostas próprias', async () => {
    const point = randomDemoPoint();
    const occurrenceId = await createOccurrence('in_progress', point);
    const res = await post(
      await body({
        location: point,
        gpsLocation: point,
        occurrenceId,
        answers: [
          { questionId: pista.id, answer: false },
          { questionId: sinal.id, answer: true },
        ],
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    const stored = await storedRequest(res.json<CreateRequestResponse>().requestId);
    expect(stored.extra.answers?.map((a) => a.answer)).toEqual([false, true]);
  });

  it('o locate entrega as perguntas sem o risco, e o detalhe do cidadão mostra as respostas', async () => {
    const located = await app.inject({
      method: 'GET',
      url: `/citizen/locate?lat=${DEMO_CENTER.lat}&lng=${DEMO_CENTER.lng}`,
      headers,
    });
    const served = located.json<{ categories: { id: string; questions: unknown }[] }>();
    expect(served.categories.find((c) => c.id === categoryId)!.questions).toEqual([
      { id: pista.id, text: pista.text },
      { id: sinal.id, text: sinal.text },
    ]);
    expect(located.body).not.toContain('"risk"');

    const res = await post(
      await body({
        answers: [
          { questionId: pista.id, answer: true },
          { questionId: sinal.id, answer: false },
        ],
      }),
    );
    const detail = await app.inject({
      method: 'GET',
      url: `/citizen/requests/${res.json<CreateRequestResponse>().requestId}`,
      headers,
    });
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json().answers).toEqual([
      { questionId: pista.id, text: pista.text, answer: true },
      { questionId: sinal.id, text: sinal.text, answer: false },
    ]);
    expect(detail.body).not.toContain('"risk"');
  });
});
