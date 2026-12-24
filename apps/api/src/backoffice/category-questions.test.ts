import { randomUUID } from 'node:crypto';
import { createDatabase, schema } from '@alocidadao/db';
import { categoryRowSchema, type CategoryQuestion } from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader, staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Perguntas da abertura (#11): só o Admin da plataforma edita, no backoffice.

const { categories, staffAuditEvents } = schema;
const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

const pista = (): CategoryQuestion => ({
  id: randomUUID(),
  text: 'O buraco está no meio da pista?',
  risk: true,
});
const sinal = (): CategoryQuestion => ({
  id: randomUUID(),
  text: 'Tem sinalização no local?',
  risk: false,
});

async function put(userId: string, tenantId: string, categoryId: string, payload: unknown) {
  return app.inject({
    method: 'PUT',
    url: `/backoffice/tenants/${tenantId}/categories/${categoryId}/questions`,
    headers: await staffAuthHeader(appDb.db, userId),
    payload: payload as Record<string, unknown>,
  });
}

async function storedQuestions(categoryId: string) {
  const [row] = await owner.db
    .select({ extraFields: categories.extraFields })
    .from(categories)
    .where(eq(categories.id, categoryId));
  return row!.extraFields;
}

describe('perguntas da categoria no backoffice', () => {
  it('o Admin troca as perguntas, a resposta traz a categoria e a auditoria registra', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    const questions = [pista(), sinal()];

    const response = await put(adminId, seed.tenantId, seed.potholeId, { questions });

    expect(response.statusCode, response.body).toBe(200);
    const row = categoryRowSchema.parse(response.json());
    expect(row.id).toBe(seed.potholeId);
    expect(row.questions).toEqual(questions);
    expect(await storedQuestions(seed.potholeId)).toEqual(questions);

    const audit = await owner.db
      .select()
      .from(staffAuditEvents)
      .where(
        and(
          eq(staffAuditEvents.staffUserId, adminId),
          eq(staffAuditEvents.action, 'category.questions_update'),
        ),
      );
    expect(audit).toHaveLength(1);
    expect(audit[0]).toMatchObject({
      tenantId: seed.tenantId,
      targetType: 'category',
      targetId: seed.potholeId,
      details: null,
    });

    // Lista vazia remove todas as perguntas.
    const cleared = await put(adminId, seed.tenantId, seed.potholeId, { questions: [] });
    expect(cleared.statusCode).toBe(200);
    expect(await storedQuestions(seed.potholeId)).toEqual([]);
  });

  it('a listagem do backoffice e a do painel trazem as perguntas', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    const questions = [pista()];
    await put(adminId, seed.tenantId, seed.potholeId, { questions });

    const staffList = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${seed.tenantId}/categories`,
      headers: await staffAuthHeader(appDb.db, adminId),
    });
    const fromStaff = staffList.json<{ items: { id: string; questions: unknown }[] }>().items;
    expect(fromStaff.find((c) => c.id === seed.potholeId)!.questions).toEqual(questions);
    expect(fromStaff.find((c) => c.id === seed.lampId)!.questions).toEqual([]);

    const tenantAdminId = await fx.newAdmin(seed.tenantId);
    const panelList = await app.inject({
      method: 'GET',
      url: '/panel/categories',
      headers: await panelAuthHeader(appDb.db, tenantAdminId, seed.tenantId),
    });
    const fromPanel = panelList.json<{ items: { id: string; questions: unknown }[] }>().items;
    expect(fromPanel.find((c) => c.id === seed.potholeId)!.questions).toEqual(questions);
  });

  // O schema do PATCH descarta `questions`; o bloqueio no banco tem teste próprio em packages/db.
  it('a edição da categoria pelo painel ignora as perguntas enviadas', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    const questions = [pista()];
    await put(adminId, seed.tenantId, seed.potholeId, { questions });
    const tenantAdminId = await fx.newAdmin(seed.tenantId);

    const edited = await app.inject({
      method: 'PATCH',
      url: `/panel/categories/${seed.potholeId}`,
      headers: await panelAuthHeader(appDb.db, tenantAdminId, seed.tenantId),
      payload: { defaultDeadlineDays: 4, questions: [sinal()] },
    });

    expect(edited.statusCode, edited.body).toBe(200);
    expect(edited.json().defaultDeadlineDays).toBe(4);
    expect(await storedQuestions(seed.potholeId)).toEqual(questions);
  });

  it('suporte recebe 403 e nada muda', async () => {
    const seed = await fx.seedPanelTenant();
    const supportId = await fx.newStaff('support');

    const response = await put(supportId, seed.tenantId, seed.potholeId, { questions: [pista()] });

    expect(response.statusCode).toBe(403);
    expect(await storedQuestions(seed.potholeId)).toEqual([]);
  });

  it('recusa mais de 5 perguntas, texto repetido, texto longo e id inválido', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    const six = Array.from({ length: 6 }, (_, i) => ({ ...sinal(), text: `Pergunta ${i}?` }));
    const invalid = [
      six,
      [pista(), { ...pista(), text: 'o buraco esta no meio da PISTA?' }],
      [{ ...pista(), text: 'a'.repeat(121) }],
      [{ ...pista(), id: 'não-é-uuid' }],
    ];
    for (const questions of invalid) {
      const response = await put(adminId, seed.tenantId, seed.potholeId, { questions });
      expect(response.statusCode, JSON.stringify(questions)).toBe(400);
    }
    expect(await storedQuestions(seed.potholeId)).toEqual([]);
  });

  it('categoria de outra prefeitura ou inexistente é 404', async () => {
    const seed = await fx.seedPanelTenant();
    const other = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');

    const foreign = await put(adminId, seed.tenantId, other.potholeId, { questions: [pista()] });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual({ code: 'category_not_found' });
    const missing = await put(adminId, seed.tenantId, randomUUID(), { questions: [pista()] });
    expect(missing.statusCode).toBe(404);
    expect(await storedQuestions(other.potholeId)).toEqual([]);
  });
});
