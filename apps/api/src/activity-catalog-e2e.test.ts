import { randomUUID } from 'node:crypto';
import { createDatabase, schema } from '@alocidadao/db';
import { seedDev } from '@alocidadao/db/seed';
import {
  activityGroupsResponseSchema,
  activitySchema,
  formsResponseSchema,
  occurrenceDetailSchema,
  tenantActivitiesResponseSchema,
  type ConnectionContext,
  type CreateRequestResponse,
  type FormDetail,
  type GeoPoint,
} from '@alocidadao/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { createStorage, newRequestPhotoKey } from './storage/s3.js';
import { testStorageConfig } from './storage/test-fixtures.js';
import { panelAuthHeader, staffAuthHeader } from './test/panel.js';
import { panelFixtures } from './test/panel-fixtures.js';
import { appAuthHeader, TEST_AUTH_SECRET, testAuthOptions } from './test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from './test/urls.js';

// Ponta a ponta do catálogo de atividades (techspec, "Testes E2E"): a equipe Alô Cidadão cria a
// atividade com um problema novo e o formulário "Cascalho / Terra", libera para a prefeitura, o
// cidadão abre pela API do app e o gestor vê no painel o problema, as respostas e o risco. No fim,
// excluir a atividade tira ela do app; restaurar e religar devolve, com a mesma liberação.

const { departments, departmentManagers, users } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const storage = createStorage(testStorageConfig);
const fx = panelFixtures(owner.db);

/** Centro da prefeitura demo (o mesmo do seed). */
const DEMO_CENTER: GeoPoint = { lat: -16.6799, lng: -49.255 };

const connection: ConnectionContext = {
  networkType: 'wifi',
  cellularGeneration: null,
  apiLatencyMs: 80,
  uploadDurationMs: 500,
  sentOffline: false,
};

let app: Awaited<ReturnType<typeof buildApp>>;
let tenantId: string;
let admin: Record<string, string>;
let manager: Record<string, string>;
let citizen: Record<string, string>;
let citizenId: string;
let managerDepartmentId: string;

const unique = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

function call(
  headers: Record<string, string>,
  method: 'GET' | 'POST' | 'PATCH',
  url: string,
  payload?: object,
) {
  return app.inject({
    method,
    url,
    headers,
    ...(payload === undefined ? {} : { payload: payload as Record<string, unknown> }),
  });
}

async function uploadPhoto() {
  const key = newRequestPhotoKey(TEST_AUTH_SECRET, citizenId);
  const { url, headers } = await storage.presignUpload(key);
  const res = await fetch(url, { method: 'PUT', headers, body: new Uint8Array(500) });
  if (!res.ok) throw new Error(`Falha ao enviar a foto de teste: ${res.status}`);
  return key;
}

/** O que o app recebe do `locate` no ponto: as atividades liberadas para o cidadão. */
async function locateNames(point: GeoPoint) {
  const res = await call(citizen, 'GET', `/citizen/locate?lat=${point.lat}&lng=${point.lng}`);
  expect(res.statusCode, res.body).toBe(200);
  const body = res.json<{
    status: string;
    tenant?: { id: string };
    categories?: { name: string }[];
  }>();
  expect(body.status).toBe('served');
  expect(body.tenant?.id).toBe(tenantId);
  return (body.categories ?? []).map((item) => item.name);
}

beforeAll(async () => {
  const seeded = await seedDev(owner.db);
  tenantId = seeded.tenantId;
  const [user] = await owner.db
    .insert(users)
    .values({ name: 'Cidadão do E2E', phone: `+55629${String(Date.now()).slice(-8)}` })
    .returning({ id: users.id });
  citizenId = user!.id;
  const [scope] = await owner.db
    .select({ id: departments.id })
    .from(departmentManagers)
    .innerJoin(departments, eq(departments.id, departmentManagers.departmentId))
    .where(eq(departmentManagers.userId, seeded.managerId))
    .limit(1);
  managerDepartmentId = scope!.id;
  app = await buildApp({ storage, database: appDb.db, auth: testAuthOptions });
  admin = await staffAuthHeader(appDb.db, await fx.newStaff('admin'));
  manager = await panelAuthHeader(appDb.db, seeded.managerId, tenantId);
  citizen = await appAuthHeader(appDb.db, citizenId);
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

describe('catálogo de atividades de ponta a ponta', () => {
  it('cria, libera, abre pelo app, mostra no painel e exclui e restaura', async () => {
    // 1. Atividade nova no catálogo, com um problema de risco e o formulário Cascalho.
    const forms = formsResponseSchema.parse(
      (await call(admin, 'GET', '/backoffice/catalog/forms')).json(),
    );
    const cascalhoId = forms.items.find((form) => form.name === 'Cascalho / Terra')!.id;
    const cascalho = (
      await call(admin, 'GET', `/backoffice/catalog/forms/${cascalhoId}`)
    ).json<FormDetail>();
    const field = (label: string) =>
      cascalho.definition.fields.find((item) => item.label.startsWith(label))!;
    const problem = await call(admin, 'POST', '/backoffice/catalog/problems', {
      name: unique('Cratera no cascalho'),
      risk: true,
    });
    expect(problem.statusCode, problem.body).toBe(201);
    const problemId = problem.json<{ id: string }>().id;
    const groups = activityGroupsResponseSchema.parse(
      (await call(admin, 'GET', '/backoffice/catalog/groups')).json(),
    ).items;
    const created = await call(admin, 'POST', '/backoffice/catalog/activities', {
      name: unique('Cascalhamento E2E'),
      icon: 'construction',
      groupId: groups[0]!.id,
      zones: ['urban', 'rural'],
      problemIds: [problemId],
      allowOther: true,
      formId: cascalhoId,
      clusterRadiusM: 30,
      mode: 'request',
    });
    expect(created.statusCode, created.body).toBe(201);
    const activity = activitySchema.parse(created.json());

    // 2. Liberada para a prefeitura demo, na secretaria do gestor, com prazo de 10 dias.
    const releasePath = `/backoffice/tenants/${tenantId}/activities`;
    const before = tenantActivitiesResponseSchema.parse(
      (await call(admin, 'GET', releasePath)).json(),
    );
    expect(before.available.map((item) => item.activityId)).toContain(activity.id);
    const release = await call(admin, 'POST', releasePath, {
      items: [
        {
          activityId: activity.id,
          departmentId: managerDepartmentId,
          deadlineDays: 10,
          workflowId: null,
        },
      ],
    });
    expect(release.statusCode, release.body).toBe(201);
    const released = tenantActivitiesResponseSchema
      .parse(release.json())
      .items.find((item) => item.activityId === activity.id)!;
    expect(released).toMatchObject({ deadlineDays: 10, active: true });
    expect(await locateNames(DEMO_CENTER)).toContain(activity.name);

    // 3. O cidadão abre pelo app, com o problema e as respostas do Cascalho.
    const finalidade = field('Finalidade');
    if (finalidade.type !== 'select') throw new Error('Finalidade deveria ser uma lista');
    const point = { lat: DEMO_CENTER.lat + 0.021, lng: DEMO_CENTER.lng - 0.017 };
    const open = await call(citizen, 'POST', '/citizen/requests', {
      clientActionId: randomUUID(),
      categoryId: released.categoryId,
      description: 'Cratera grande na rua de terra',
      occurredAt: new Date().toISOString(),
      gpsLocation: point,
      location: point,
      address: 'Rua de Terra, 10',
      photoKeys: [await uploadPhoto()],
      connection,
      problemId,
      answers: {
        [finalidade.id]: finalidade.options[2]!.id,
        [field('Quantidade estimada').id]: 3,
        [field('Estou ciente').id]: true,
      },
    });
    expect(open.statusCode, open.body).toBe(201);
    const { requestId } = open.json<CreateRequestResponse>();

    // 4. No painel: o problema, as respostas na ordem do formulário e o selo de risco.
    const [stored] = await owner.db
      .select({ occurrenceId: schema.requests.occurrenceId })
      .from(schema.requests)
      .where(eq(schema.requests.id, requestId));
    const detail = await call(manager, 'GET', `/panel/occurrences/${stored!.occurrenceId}`);
    expect(detail.statusCode, detail.body).toBe(200);
    const occurrence = occurrenceDetailSchema.parse(detail.json());
    expect(occurrence.category.name).toBe(activity.name);
    const report = occurrence.requests.find((item) => item.protocol)!;
    expect(report.problem).toEqual({
      name: expect.stringContaining('Cratera no cascalho'),
      other: false,
    });
    expect(report.hasRisk).toBe(true);
    expect(report.anonymous).toBe(false);
    expect(report.answers.map((answer) => [answer.label, answer.display])).toEqual([
      ['Finalidade', 'Acesso ou garagem'],
      ['Quantidade estimada', '3 caçambas'],
      [field('Estou ciente').label, 'Confirmado'],
    ]);

    // 5. Excluir tira a atividade do app e retira a liberação. Restaurar volta a atividade ao
    // catálogo, mas não religa (techspec): a equipe religa na aba da prefeitura, a mesma liberação.
    const activityPath = `/backoffice/catalog/activities/${activity.id}`;
    const removed = await call(admin, 'PATCH', activityPath, { active: false });
    expect(removed.statusCode, removed.body).toBe(200);
    expect(await locateNames(DEMO_CENTER)).not.toContain(activity.name);
    const restored = await call(admin, 'PATCH', activityPath, { active: true });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(await locateNames(DEMO_CENTER)).not.toContain(activity.name);
    const retired = tenantActivitiesResponseSchema
      .parse((await call(admin, 'GET', releasePath)).json())
      .items.find((item) => item.activityId === activity.id);
    expect(retired).toMatchObject({ active: false, activityActive: true, openRequestCount: 1 });
    const religar = await call(admin, 'PATCH', `${releasePath}/${released.categoryId}`, {
      active: true,
    });
    expect(religar.statusCode, religar.body).toBe(200);
    expect(await locateNames(DEMO_CENTER)).toContain(activity.name);
    const after = tenantActivitiesResponseSchema.parse(
      (await call(admin, 'GET', releasePath)).json(),
    );
    expect(after.items.find((item) => item.activityId === activity.id)).toMatchObject({
      categoryId: released.categoryId,
      deadlineDays: 10,
      active: true,
    });
  });
});
