import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  activitiesResponseSchema,
  activityGroupsResponseSchema,
  activitySchema,
  formDetailSchema,
  formsResponseSchema,
  problemSchema,
  problemsResponseSchema,
  type FormDefinition,
} from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Catálogo de atividades no backoffice (tarefa 2.0): leitura da equipe, escrita do Admin, excluir
// e restaurar, 409 do item em uso e auditoria.

const { activities, activityGroups, categories, staffAuditEvents } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: Record<string, string>;
let support: Record<string, string>;
let adminId: string;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
  adminId = await fx.newStaff('admin');
  admin = await staffAuthHeader(appDb.db, adminId);
  support = await staffAuthHeader(appDb.db, await fx.newStaff('support'));
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

const unique = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

const linkForm = (): FormDefinition => ({
  photos: { mode: 'hidden', min: 0, max: 0 },
  description: { mode: 'hidden' },
  location: { mode: 'optional' },
  allowAnonymous: false,
  fields: [{ id: randomUUID(), type: 'link', label: 'Emitir segunda via' }],
});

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

async function newGroup(iconGroup: 'infrastructure' | 'environment' = 'infrastructure') {
  const res = await call(admin, 'POST', '/backoffice/catalog/groups', {
    name: unique('Grupo'),
    iconGroup,
  });
  expect(res.statusCode, res.body).toBe(201);
  return res.json<{ id: string; name: string }>();
}

async function newProblem(risk = false) {
  const res = await call(admin, 'POST', '/backoffice/catalog/problems', {
    name: unique('Problema'),
    risk,
  });
  expect(res.statusCode, res.body).toBe(201);
  return problemSchema.parse(res.json());
}

async function newActivity(overrides: Record<string, unknown> = {}) {
  const group = await newGroup();
  const problem = await newProblem();
  const res = await call(admin, 'POST', '/backoffice/catalog/activities', {
    name: unique('Atividade'),
    icon: 'bug',
    groupId: group.id,
    zones: ['urban'],
    problemIds: [problem.id],
    allowOther: true,
    formId: null,
    clusterRadiusM: 40,
    mode: 'request',
    ...overrides,
  });
  expect(res.statusCode, res.body).toBe(201);
  return activitySchema.parse(res.json());
}

async function auditActions(targetId: string) {
  const rows = await owner.db
    .select({ action: staffAuditEvents.action, details: staffAuditEvents.details })
    .from(staffAuditEvents)
    .where(eq(staffAuditEvents.targetId, targetId))
    .orderBy(staffAuditEvents.createdAt);
  return rows.map((row) => row.action);
}

describe('catálogo de atividades: leitura e permissões', () => {
  it('a equipe lê o catálogo inicial; só o Admin grava', async () => {
    const list = await call(support, 'GET', '/backoffice/catalog/activities');
    expect(list.statusCode).toBe(200);
    const items = activitiesResponseSchema.parse(list.json()).items;
    const paving = items.find((item) => item.name === 'Pavimentação e Vias')!;
    expect(paving).toMatchObject({
      icon: 'construction',
      groupName: 'Zeladoria e Infraestrutura Urbana',
      formName: 'Pavimentação',
      origin: 'base',
      zones: ['urban'],
    });
    expect(paving.problems.map((problem) => problem.name)[0]).toBe('Tapa-buraco');

    const groups = activityGroupsResponseSchema.parse(
      (await call(support, 'GET', '/backoffice/catalog/groups')).json(),
    ).items;
    expect(groups.length).toBeGreaterThanOrEqual(11);
    const forms = formsResponseSchema.parse(
      (await call(support, 'GET', '/backoffice/catalog/forms')).json(),
    ).items;
    expect(forms[0]).toMatchObject({ name: 'Padrão', isDefault: true });

    const problems = problemsResponseSchema.parse(
      (await call(support, 'GET', '/backoffice/catalog/problems')).json(),
    ).items;
    // RF-05: o problema mostra as atividades que o usam.
    const fallen = problems.find((problem) => problem.name === 'Árvore caída')!;
    expect(fallen.activities.length).toBeGreaterThanOrEqual(2);

    const name = unique('Negado');
    const denials: [string, 'POST' | 'PATCH', string, object][] = [
      ['grupo', 'POST', '/backoffice/catalog/groups', { name, iconGroup: 'environment' }],
      ['problema', 'POST', '/backoffice/catalog/problems', { name, risk: false }],
      ['formulário', 'POST', '/backoffice/catalog/forms', { name, definition: linkForm() }],
      [
        'atividade',
        'POST',
        '/backoffice/catalog/activities',
        {
          name,
          icon: 'bug',
          groupId: paving.groupId,
          zones: ['urban'],
          problemIds: [paving.problems[0]!.id],
          allowOther: true,
          formId: null,
          clusterRadiusM: 30,
          mode: 'request',
        },
      ],
      ['edição', 'PATCH', `/backoffice/catalog/activities/${paving.id}`, { name }],
    ];
    for (const [label, method, url, payload] of denials) {
      const denied = await call(support, method, url, payload);
      expect(denied.statusCode, label).toBe(403);
      expect(denied.json(), label).toEqual({ code: 'admin_only' });
    }
    const anonymous = await app.inject({ method: 'GET', url: '/backoffice/catalog/activities' });
    expect(anonymous.statusCode).toBe(401);
  });
});

describe('catálogo de atividades: escrita', () => {
  it('cria a atividade com um problema do catálogo e um novo, na ordem, e audita', async () => {
    const group = await newGroup('environment');
    const existing = await newProblem();
    const newName = unique('Problema novo');
    const res = await call(admin, 'POST', '/backoffice/catalog/activities', {
      name: unique('Atividade'),
      icon: 'trees',
      groupId: group.id,
      zones: ['urban', 'rural'],
      problemIds: [existing.id],
      newProblems: [{ name: newName, risk: true }],
      allowOther: false,
      formId: null,
      clusterRadiusM: 0,
      mode: 'request',
    });
    expect(res.statusCode, res.body).toBe(201);
    const activity = activitySchema.parse(res.json());
    expect(activity).toMatchObject({
      iconGroup: 'environment',
      zones: ['urban', 'rural'],
      formName: 'Padrão',
      clusterRadiusM: 0,
      origin: 'created',
      releasedTenantCount: 0,
    });
    expect(activity.problems.map((problem) => [problem.name, problem.risk])).toEqual([
      [existing.name, false],
      [newName, true],
    ]);
    expect(await auditActions(activity.id)).toEqual(['activity.create']);

    // A ordem nova troca a lista; um problema novo sozinho vai para o fim.
    const reordered = await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, {
      problemIds: [activity.problems[1]!.id, existing.id],
    });
    expect(reordered.statusCode, reordered.body).toBe(200);
    expect(activitySchema.parse(reordered.json()).problems.map((p) => p.id)).toEqual([
      activity.problems[1]!.id,
      existing.id,
    ]);
    const appended = await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, {
      newProblems: [{ name: unique('Último'), risk: false }],
    });
    expect(activitySchema.parse(appended.json()).problems).toHaveLength(3);
  });

  it('recusa nome repetido, sem problema, ícone fora da lista e "só link" sem campo de link', async () => {
    const activity = await newActivity();
    const group = await newGroup();
    const problem = await newProblem();
    const base = {
      icon: 'bug',
      groupId: group.id,
      zones: ['urban'],
      problemIds: [problem.id],
      allowOther: true,
      formId: null,
      clusterRadiusM: 30,
      mode: 'request',
    };
    const taken = await call(admin, 'POST', '/backoffice/catalog/activities', {
      ...base,
      name: ` ${activity.name.toUpperCase()} `,
    });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({
      code: 'name_taken',
      existing: { id: activity.id, active: true },
    });

    const empty = await call(admin, 'POST', '/backoffice/catalog/activities', {
      ...base,
      name: unique('Vazia'),
      problemIds: [],
    });
    expect(empty.statusCode).toBe(400);
    const icon = await call(admin, 'POST', '/backoffice/catalog/activities', {
      ...base,
      name: unique('Ícone'),
      icon: 'não-existe',
    });
    expect(icon.statusCode).toBe(400);
    const linkOnly = await call(admin, 'POST', '/backoffice/catalog/activities', {
      ...base,
      name: unique('Só link'),
      mode: 'link_only',
    });
    expect(linkOnly.statusCode).toBe(422);
    expect(linkOnly.json()).toEqual({ code: 'link_only_without_links' });

    const problemTaken = await call(admin, 'POST', '/backoffice/catalog/activities', {
      ...base,
      name: unique('Problema repetido'),
      newProblems: [{ name: problem.name, risk: false }],
    });
    expect(problemTaken.statusCode).toBe(409);
    expect(problemTaken.json()).toMatchObject({
      code: 'problem_name_taken',
      problemName: problem.name,
    });
  });

  it('formulário com link aceita "só link"; o padrão não sai e o formulário em uso dá 409', async () => {
    const created = await call(admin, 'POST', '/backoffice/catalog/forms', {
      name: unique('Formulário'),
      definition: linkForm(),
    });
    expect(created.statusCode, created.body).toBe(201);
    const form = formDetailSchema.parse(created.json());
    const activity = await newActivity({ formId: form.id, mode: 'link_only' });
    expect(activity.formName).toBe(form.name);

    const inUse = await call(admin, 'PATCH', `/backoffice/catalog/forms/${form.id}`, {
      active: false,
    });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toEqual({
      code: 'in_use',
      inUse: { activities: [{ id: activity.id, name: activity.name }] },
    });
    // Tirar o último link de um formulário usado por atividade "só link".
    const noLinks = await call(admin, 'PATCH', `/backoffice/catalog/forms/${form.id}`, {
      definition: { ...linkForm(), fields: [] },
    });
    expect(noLinks.statusCode).toBe(422);

    const forms = formsResponseSchema.parse(
      (await call(admin, 'GET', '/backoffice/catalog/forms')).json(),
    ).items;
    const standard = forms.find((item) => item.isDefault)!;
    const keep = await call(admin, 'PATCH', `/backoffice/catalog/forms/${standard.id}`, {
      active: false,
    });
    expect(keep.statusCode).toBe(409);
    expect(keep.json()).toEqual({ code: 'form_default' });

    const invalid = await call(admin, 'POST', '/backoffice/catalog/forms', {
      name: unique('Inválido'),
      definition: { ...linkForm(), photos: { mode: 'required', min: 0, max: 3 } },
    });
    expect(invalid.statusCode).toBe(400);
  });

  it('categoria interna em uso não sai; a cor nova vai para as atividades', async () => {
    const activity = await newActivity();
    const inUse = await call(admin, 'PATCH', `/backoffice/catalog/groups/${activity.groupId}`, {
      active: false,
    });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toMatchObject({
      code: 'in_use',
      inUse: { activities: [{ id: activity.id }] },
    });
    const recolor = await call(admin, 'PATCH', `/backoffice/catalog/groups/${activity.groupId}`, {
      iconGroup: 'public_services',
    });
    expect(recolor.statusCode, recolor.body).toBe(200);
    const [row] = await owner.db
      .select({ iconGroup: activities.iconGroup })
      .from(activities)
      .where(eq(activities.id, activity.id));
    expect(row!.iconGroup).toBe('public_services');
    expect(await auditActions(activity.groupId!)).toEqual([
      'activity_group.create',
      'activity_group.update',
    ]);
  });

  it('problema único de uma atividade não sai; os outros saem e voltam', async () => {
    const activity = await newActivity();
    const only = activity.problems[0]!;
    const blocked = await call(admin, 'PATCH', `/backoffice/catalog/problems/${only.id}`, {
      active: false,
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toMatchObject({ code: 'problem_last_of_activity' });

    const second = await newProblem();
    await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, {
      problemIds: [only.id, second.id],
    });
    const removed = await call(admin, 'PATCH', `/backoffice/catalog/problems/${second.id}`, {
      active: false,
    });
    expect(removed.statusCode).toBe(200);
    const after = activitySchema.parse(
      (await call(admin, 'GET', `/backoffice/catalog/activities/${activity.id}`)).json(),
    );
    expect(after.problems.map((problem) => problem.id)).toEqual([only.id]);
    // Excluído some da lista; "Mostrar excluídos" traz de volta.
    const visible = problemsResponseSchema.parse(
      (await call(admin, 'GET', '/backoffice/catalog/problems')).json(),
    ).items;
    expect(visible.some((problem) => problem.id === second.id)).toBe(false);
    const all = problemsResponseSchema.parse(
      (await call(admin, 'GET', '/backoffice/catalog/problems?includeInactive=true')).json(),
    ).items;
    expect(all.find((problem) => problem.id === second.id)?.active).toBe(false);
    const restored = await call(admin, 'PATCH', `/backoffice/catalog/problems/${second.id}`, {
      active: true,
    });
    expect(restored.statusCode).toBe(200);
    expect(await auditActions(second.id)).toEqual([
      'problem.create',
      'problem.deactivate',
      'problem.reactivate',
    ]);
  });

  it('excluir a atividade liberada a tira da prefeitura; restaurar não religa', async () => {
    const activity = await newActivity();
    const seed = await fx.seedPanelTenant();
    const released = await call(admin, 'POST', `/backoffice/tenants/${seed.tenantId}/activities`, {
      items: [
        { activityId: activity.id, departmentId: seed.worksId, deadlineDays: 5, workflowId: null },
      ],
    });
    expect(released.statusCode, released.body).toBe(201);
    const counted = activitySchema.parse(
      (await call(admin, 'GET', `/backoffice/catalog/activities/${activity.id}`)).json(),
    );
    expect(counted.releasedTenantCount).toBe(1);

    const deleted = await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, {
      active: false,
    });
    expect(deleted.statusCode, deleted.body).toBe(200);
    expect(activitySchema.parse(deleted.json())).toMatchObject({
      active: false,
      releasedTenantCount: 0,
    });
    const release = () =>
      withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
        tx
          .select({ active: categories.active })
          .from(categories)
          .where(
            and(eq(categories.tenantId, seed.tenantId), eq(categories.activityId, activity.id)),
          ),
      );
    expect(await release()).toEqual([{ active: false }]);

    const restored = await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, {
      active: true,
    });
    expect(restored.statusCode, restored.body).toBe(200);
    expect(await release()).toEqual([{ active: false }]);
    expect(await auditActions(activity.id)).toEqual([
      'activity.create',
      'activity.deactivate',
      'activity.reactivate',
    ]);

    // Restaurar exige a categoria interna ativa.
    await owner.db
      .update(activityGroups)
      .set({ active: false })
      .where(eq(activityGroups.id, activity.groupId!));
    await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, { active: false });
    const blocked = await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, {
      active: true,
    });
    expect(blocked.statusCode).toBe(422);
    expect(blocked.json()).toEqual({ code: 'group_unavailable' });
  });
});
