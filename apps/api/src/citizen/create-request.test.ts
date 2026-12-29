import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase, geoPoint, schema, withContext } from '@alocidadao/db';
import { DEMO_UNSERVED_CENTER, seedDev } from '@alocidadao/db/seed';
import type {
  ConnectionContext,
  CreateRequestInput,
  CreateRequestResponse,
  FormDefinition,
  GeoPoint,
  OccurrenceStatus,
} from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { createStorage, newRequestPhotoKey } from '../storage/s3.js';
import { testStorageConfig } from '../storage/test-fixtures.js';
import { panelAuthHeader } from '../test/panel.js';
import { appAuthHeader, TEST_AUTH_SECRET, testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import { insertTestCategory } from '@alocidadao/db/testing';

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
  activities,
  activityProblems,
  problems,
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
/** Problema "Tapa-buraco" de Pavimentação e Vias: o que o body padrão escolhe. */
let problemId: string;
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
    problemId,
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

async function problemByName(name: string) {
  const { rows } = await owner.db.execute<{ id: string }>(
    sql`SELECT id FROM problems WHERE name = ${name}`,
  );
  return rows[0]!.id;
}

/**
 * A liberação da atividade do catálogo na prefeitura demo: o id que a abertura envia, os
 * problemas em ordem e o formulário que vale (o da atividade ou o padrão).
 */
async function released(activityName: string) {
  const { rows } = await owner.db.execute<{
    category_id: string;
    problem_ids: string[];
    definition: FormDefinition;
  }>(sql`
    SELECT c.id AS category_id,
      array(SELECT ap.problem_id::text FROM activity_problems ap
            WHERE ap.activity_id = a.id ORDER BY ap.position) AS problem_ids,
      coalesce(f.definition, (SELECT d.definition FROM forms d WHERE d.is_default)) AS definition
    FROM categories c
    JOIN activities a ON a.id = c.activity_id
    LEFT JOIN forms f ON f.id = a.form_id
    WHERE c.tenant_id = ${demoTenantId} AND a.name = ${activityName}
  `);
  const row = rows[0]!;
  const field = (label: string) => row.definition.fields.find((f) => f.label === label)!;
  return { categoryId: row.category_id, problemIds: row.problem_ids, form: row.definition, field };
}

/** Atividade nova, com um problema, liberada na prefeitura demo. */
async function newReleasedActivity(values: Partial<typeof activities.$inferInsert> = {}) {
  const [department] = await owner.db
    .select({ id: departments.id })
    .from(departments)
    .where(eq(departments.tenantId, demoTenantId))
    .limit(1);
  const [activity] = await owner.db
    .insert(activities)
    .values({ name: `Temporária ${randomUUID()}`, ...values })
    .returning();
  const [problem] = await owner.db
    .insert(problems)
    .values({ name: `Problema ${randomUUID()}` })
    .returning();
  await owner.db
    .insert(activityProblems)
    .values({ activityId: activity!.id, problemId: problem!.id, position: 0 });
  const category = await insertTestCategory(owner.db, {
    tenantId: demoTenantId,
    departmentId: department!.id,
    activityId: activity!.id,
    name: activity!.name,
  });
  return { categoryId: category.id, problemId: problem!.id, activityId: activity!.id };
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
  problemId = await problemByName('Tapa-buraco');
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
    const other = await newReleasedActivity();
    const res = await post(
      await body({ occurrenceId, categoryId: other.categoryId, problemId: other.problemId }),
    );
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
    const temporary = await newReleasedActivity();
    const input = await body({ categoryId: temporary.categoryId, problemId: temporary.problemId });
    const first = await post(input);
    expect(first.statusCode, first.body).toBe(201);
    await owner.db
      .update(categories)
      .set({ active: false })
      .where(eq(categories.id, temporary.categoryId));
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
    const foreign = await insertTestCategory(owner.db, {
      tenantId: tenant!.id,
      departmentId: department!.id,
      name: 'Buraco na via',
    });

    const res = await post(await body({ categoryId: foreign.id }));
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

describe('abertura com o catálogo de atividades', () => {
  const stored = async (requestId: string) => {
    const [row] = await owner.db
      .select({
        problemId: requests.problemId,
        problemOther: requests.problemOther,
        anonymous: requests.anonymous,
        extra: requests.extra,
        hasRisk: requests.hasRisk,
        description: requests.description,
      })
      .from(requests)
      .where(eq(requests.id, requestId));
    return row!;
  };
  const created = (res: { json: <T>() => T }) => res.json<CreateRequestResponse>().requestId;

  it('Cascalho: grava a cópia do problema e do formulário; sem o aceite obrigatório, recusa o campo', async () => {
    const gravel = await released('Apoio a Obras / Materiais');
    const purpose = gravel.field('Finalidade');
    const amount = gravel.field('Quantidade estimada');
    const accept = gravel.field(
      'Estou ciente de que o pedido passará por vistoria técnica e seguirá o cronograma da prefeitura',
    );
    if (purpose.type !== 'select') throw new Error('Finalidade deveria ser lista');
    const answers = { [purpose.id]: purpose.options[0]!.id, [amount.id]: 2 };

    const refused = await post(
      await body({ categoryId: gravel.categoryId, problemId: gravel.problemIds[0], answers }),
    );
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({
      code: 'form_invalid',
      fields: [{ field: accept.id, code: 'required' }],
    });

    const res = await post(
      await body({
        categoryId: gravel.categoryId,
        problemId: gravel.problemIds[0],
        answers: { ...answers, [accept.id]: true },
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    const row = await stored(created(res));
    expect(row.problemId).toBe(gravel.problemIds[0]);
    expect(row.problemOther).toBe(false);
    expect(row.extra.problem).toMatchObject({
      id: gravel.problemIds[0],
      other: false,
      risk: false,
    });
    expect(row.extra.form).toMatchObject({
      formName: 'Cascalho / Terra',
      values: {
        [purpose.id]: { value: purpose.options[0]!.id, triggersRisk: false },
        [amount.id]: { value: 2, triggersRisk: false },
        [accept.id]: { value: true, triggersRisk: false },
      },
    });
    // A cópia leva os campos da época: mudar o formulário depois não muda esta solicitação.
    expect(row.extra.form!.fields).toEqual(gravel.form.fields);
    expect(row.hasRisk).toBe(false);
  });

  it('sem problema é problem_required (inclusive o app antigo, com a lista de respostas)', async () => {
    const { problemId: _omit, ...withoutProblem } = await body();
    const res = await post(withoutProblem);
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({
      code: 'problem_required',
      fields: [{ field: 'problem', code: 'required' }],
    });
    const old = await post({
      ...withoutProblem,
      answers: [{ questionId: randomUUID(), answer: true }],
    });
    expect(old.statusCode).toBe(422);
    expect(old.json()).toMatchObject({ code: 'problem_required' });
  });

  it('problema de outra atividade ou "Outro" sem permissão é problem_invalid', async () => {
    const gravel = await released('Apoio a Obras / Materiais');
    const roads = await released('Cascalhamento');
    for (const payload of [
      { problemId: gravel.problemIds[0] },
      { categoryId: roads.categoryId, problemId: 'other' as const },
    ]) {
      const res = await post(await body(payload));
      expect(res.statusCode).toBe(422);
      expect(res.json()).toMatchObject({ code: 'problem_invalid' });
    }
  });

  it('"Outro" exige a descrição; com ela, grava sem problema do catálogo', async () => {
    const refused = await post(await body({ problemId: 'other', description: '   ' }));
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({
      code: 'form_invalid',
      fields: [{ field: 'description', code: 'required' }],
    });

    const res = await post(await body({ problemId: 'other', description: 'Bueiro sem tampa' }));
    expect(res.statusCode, res.body).toBe(201);
    const row = await stored(created(res));
    expect(row).toMatchObject({
      problemId: null,
      problemOther: true,
      description: 'Bueiro sem tampa',
    });
    expect(row.extra.problem).toEqual({ id: null, name: 'Outro', risk: false, other: true });
  });

  it('campo que o formulário não tem mais é form_changed (o app recarrega o locate)', async () => {
    const res = await post(await body({ answers: { [randomUUID()]: true } }));
    expect(res.statusCode).toBe(422);
    expect(res.json()).toMatchObject({ code: 'form_changed' });
  });

  it('anonimato só quando o formulário permite', async () => {
    const refused = await post(await body({ anonymous: true }));
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({ code: 'anonymous_not_allowed' });

    const report = await released('Obras Irregulares');
    const res = await post(
      await body({
        categoryId: report.categoryId,
        problemId: report.problemIds[0],
        anonymous: true,
      }),
    );
    expect(res.statusCode, res.body).toBe(201);
    expect((await stored(created(res))).anonymous).toBe(true);
  });

  it('atividade "só link" não abre solicitação', async () => {
    const linkOnly = await newReleasedActivity({ mode: 'link_only' });
    const res = await post(
      await body({ categoryId: linkOnly.categoryId, problemId: linkOnly.problemId }),
    );
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'activity_link_only' });
  });

  it('as fotos seguem o formulário: obrigatória, opcional ou oculta', async () => {
    const required = await post(await body({ photoKeys: [] }));
    expect(required.statusCode).toBe(422);
    expect(required.json()).toEqual({
      code: 'form_invalid',
      fields: [{ field: 'photos', code: 'required' }],
    });

    // Atendimento: foto opcional e descrição obrigatória.
    const service = await released('Elogios e Sugestões');
    const withoutPhoto = await post(
      await body({
        categoryId: service.categoryId,
        problemId: service.problemIds[0],
        photoKeys: [],
        description: 'Quero registrar uma reclamação',
      }),
    );
    expect(withoutPhoto.statusCode, withoutPhoto.body).toBe(201);
    const none = await owner.db
      .select()
      .from(photos)
      .where(eq(photos.requestId, created(withoutPhoto)));
    expect(none).toEqual([]);

    // Tributos: sem foto.
    const taxes = await released('Tributos');
    const hidden = await post(
      await body({
        categoryId: taxes.categoryId,
        problemId: taxes.problemIds[0],
        description: 'Segunda via do IPTU',
      }),
    );
    expect(hidden.statusCode).toBe(422);
    expect(hidden.json()).toEqual({
      code: 'form_invalid',
      fields: [{ field: 'photos', code: 'not_allowed' }],
    });
  });

  it('o risco vem do problema, da opção de lista e do "Sim" na pergunta de risco', async () => {
    const trees = await released('Arborização');
    const fallen = await problemByName('Árvore caída');
    const byProblem = await post(await body({ categoryId: trees.categoryId, problemId: fallen }));
    expect(byProblem.statusCode, byProblem.body).toBe(201);
    expect((await stored(created(byProblem))).hasRisk).toBe(true);

    const roads = await released('Cascalhamento');
    const situation = roads.field('Situação da via');
    if (situation.type !== 'select') throw new Error('Situação da via deveria ser lista');
    const blocked = situation.options.find((o) => o.label.startsWith('Trânsito totalmente'))!;
    const reference = roads.field('Ponto de referência');
    const required = { [reference.id]: 'Depois da ponte do córrego' };
    const byOption = await post(
      await body({
        categoryId: roads.categoryId,
        problemId: roads.problemIds[0],
        answers: { ...required, [situation.id]: blocked.id },
      }),
    );
    expect(byOption.statusCode, byOption.body).toBe(201);
    expect((await stored(created(byOption))).hasRisk).toBe(true);

    const paving = await released('Pavimentação e Vias');
    const middle = paving.field('O buraco está no meio da pista?');
    const yes = await post(await body({ answers: { [middle.id]: true } }));
    const no = await post(await body({ answers: { [middle.id]: false } }));
    expect((await stored(created(yes))).hasRisk).toBe(true);
    expect((await stored(created(no))).hasRisk).toBe(false);
  });

  it('apoiar uma ocorrência também exige o problema e guarda a cópia própria', async () => {
    const occurrenceId = await createOccurrence('triage');
    const { problemId: _omit, ...withoutProblem } = await body({ occurrenceId });
    const refused = await post(withoutProblem);
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toMatchObject({ code: 'problem_required' });

    const res = await post(await body({ occurrenceId }));
    expect(res.statusCode, res.body).toBe(201);
    expect((await stored(created(res))).extra.problem).toMatchObject({ id: problemId });
  });

  it('repetir um envio já gravado vale mesmo com o formulário mudado depois', async () => {
    const input = await body();
    expect((await post(input)).statusCode).toBe(201);
    const again = await post({ ...input, answers: { [randomUUID()]: true } });
    expect(again.statusCode).toBe(200);
    expect(again.json<CreateRequestResponse>().duplicate).toBe(true);
  });

  it('o histórico do cidadão mostra o problema e as respostas, sem o risco', async () => {
    const paving = await released('Pavimentação e Vias');
    const middle = paving.field('O buraco está no meio da pista?');
    const res = await post(await body({ answers: { [middle.id]: true } }));
    const detail = await app.inject({
      method: 'GET',
      url: `/citizen/requests/${created(res)}`,
      headers,
    });
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json()).toMatchObject({
      problem: { name: 'Tapa-buraco', other: false },
      answers: [{ label: middle.label, type: 'yes_no', display: 'Sim' }],
    });
    expect(detail.body).not.toContain('"risk"');
  });

  it('a solicitação anônima não identifica o cidadão no painel', async () => {
    const report = await released('Obras Irregulares');
    const anonymousId = await createCitizen();
    const [citizen] = await owner.db.select().from(users).where(eq(users.id, anonymousId));
    const res = await post(
      await body({
        categoryId: report.categoryId,
        problemId: report.problemIds[0],
        anonymous: true,
        photoKeys: [await uploadPhoto(anonymousId)],
      }),
      await appAuthHeader(appDb.db, anonymousId),
    );
    expect(res.statusCode, res.body).toBe(201);
    const [request] = await owner.db
      .select({ occurrenceId: requests.occurrenceId })
      .from(requests)
      .where(eq(requests.id, created(res)));
    const panel = await panelAuthHeader(appDb.db, managerId, demoTenantId);
    const detail = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${request!.occurrenceId}`,
      headers: panel,
    });
    const workflow = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${request!.occurrenceId}/workflow`,
      headers: panel,
    });
    expect(detail.statusCode, detail.body).toBe(200);
    expect(detail.json().requests[0]).toMatchObject({ anonymous: true });
    expect(workflow.json().history[0]).toMatchObject({
      opening: 'citizen',
      actorName: 'Cidadão anônimo',
    });
    for (const text of [detail.body, workflow.body]) {
      expect(text).not.toContain(citizen!.name);
      expect(text).not.toContain(citizen!.phone!);
    }
  });
});
