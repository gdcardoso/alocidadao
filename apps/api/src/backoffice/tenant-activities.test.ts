import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  activitySchema,
  tenantActivitiesResponseSchema,
  tenantActivitySchema,
} from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Liberação de atividades por prefeitura (RF-22 a RF-26): secretaria ligada, workflow publicado,
// religar sem duplicar, links só https e auditoria.

const { categories, departments, staffAuditEvents, workflows, workflowVersions } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;
let admin: Record<string, string>;
let support: Record<string, string>;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
  admin = await staffAuthHeader(appDb.db, await fx.newStaff('admin'));
  support = await staffAuthHeader(appDb.db, await fx.newStaff('support'));
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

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

/** Atividade nova no catálogo; com `linkFieldId`, num formulário só com um campo de link. */
async function newActivity(linkFieldId?: string) {
  const group = await call(admin, 'POST', '/backoffice/catalog/groups', {
    name: unique('Grupo'),
    iconGroup: 'infrastructure',
  });
  const problem = await call(admin, 'POST', '/backoffice/catalog/problems', {
    name: unique('Problema'),
    risk: false,
  });
  let formId: string | null = null;
  if (linkFieldId) {
    const form = await call(admin, 'POST', '/backoffice/catalog/forms', {
      name: unique('Formulário'),
      definition: {
        photos: { mode: 'hidden', min: 0, max: 0 },
        description: { mode: 'hidden' },
        location: { mode: 'optional' },
        allowAnonymous: false,
        fields: [{ id: linkFieldId, type: 'link', label: 'Emitir segunda via' }],
      },
    });
    formId = form.json<{ id: string }>().id;
  }
  const res = await call(admin, 'POST', '/backoffice/catalog/activities', {
    name: unique('Atividade'),
    icon: 'receipt',
    groupId: group.json<{ id: string }>().id,
    zones: ['urban'],
    problemIds: [problem.json<{ id: string }>().id],
    allowOther: true,
    formId,
    clusterRadiusM: 30,
    mode: linkFieldId ? 'link_only' : 'request',
  });
  expect(res.statusCode, res.body).toBe(201);
  return activitySchema.parse(res.json());
}

async function addWorkflow(tenantId: string, status: 'published' | 'draft') {
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [wf] = await tx
      .insert(workflows)
      .values({ tenantId, name: unique('Fluxo') })
      .returning();
    await tx
      .insert(workflowVersions)
      .values({ tenantId, workflowId: wf!.id, versionNumber: 1, status });
    return wf!.id;
  });
}

async function auditOf(tenantId: string, categoryId: string) {
  const rows = await owner.db
    .select({ action: staffAuditEvents.action })
    .from(staffAuditEvents)
    .where(and(eq(staffAuditEvents.tenantId, tenantId), eq(staffAuditEvents.targetId, categoryId)))
    .orderBy(staffAuditEvents.createdAt);
  return rows.map((row) => row.action);
}

const releasePath = (tenantId: string) => `/backoffice/tenants/${tenantId}/activities`;

describe('liberação de atividades para a prefeitura', () => {
  it('sem secretaria ligada, as atividades vêm bloqueadas e liberar é recusado', async () => {
    const tenantId = await fx.createTenant();
    await withContext(owner.db, { tenantId }, (tx) =>
      tx.insert(departments).values({ tenantId, name: 'Prefeitura', kind: 'central' }),
    );
    const activity = await newActivity();
    const list = tenantActivitiesResponseSchema.parse(
      (await call(support, 'GET', releasePath(tenantId))).json(),
    );
    expect(list.items).toEqual([]);
    // A central não é opção de secretaria da atividade.
    expect(list.departments).toEqual([]);
    expect(list.available.find((item) => item.activityId === activity.id)?.blockedReason).toBe(
      'department_missing',
    );
    const central = await withContext(owner.db, { tenantId }, (tx) =>
      tx.select({ id: departments.id }).from(departments).where(eq(departments.tenantId, tenantId)),
    );
    const refused = await call(admin, 'POST', releasePath(tenantId), {
      items: [
        {
          activityId: activity.id,
          departmentId: central[0]!.id,
          deadlineDays: 7,
          workflowId: null,
        },
      ],
    });
    expect(refused.statusCode).toBe(422);
    expect(refused.json()).toEqual({ code: 'department_missing', activityId: activity.id });
  });

  it('libera em lote com prazo e workflow publicado, e audita', async () => {
    const seed = await fx.seedPanelTenant();
    const [first, second] = [await newActivity(), await newActivity()];
    const workflowId = await addWorkflow(seed.tenantId, 'published');
    const res = await call(admin, 'POST', releasePath(seed.tenantId), {
      items: [
        { activityId: first.id, departmentId: seed.worksId, deadlineDays: 3, workflowId },
        { activityId: second.id, departmentId: seed.lightsId, deadlineDays: 10, workflowId: null },
      ],
    });
    expect(res.statusCode, res.body).toBe(201);
    const body = tenantActivitiesResponseSchema.parse(res.json());
    const released = body.items.find((item) => item.activityId === first.id)!;
    expect(released).toMatchObject({
      name: first.name,
      icon: 'receipt',
      departmentId: seed.worksId,
      departmentName: 'Obras',
      deadlineDays: 3,
      workflowId,
      active: true,
      links: [],
      missingLinks: [],
    });
    expect(body.available.some((item) => item.activityId === first.id)).toBe(false);
    expect(body.workflows.some((item) => item.id === workflowId)).toBe(true);
    expect(await auditOf(seed.tenantId, released.categoryId)).toEqual(['tenant_activity.release']);

    // De novo: já liberada.
    const again = await call(admin, 'POST', releasePath(seed.tenantId), {
      items: [
        { activityId: first.id, departmentId: seed.worksId, deadlineDays: 3, workflowId: null },
      ],
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ code: 'activity_already_released', activityId: first.id });
  });

  it('o lote é uma transação: workflow sem publicação recusa tudo', async () => {
    const seed = await fx.seedPanelTenant();
    const [ok, bad] = [await newActivity(), await newActivity()];
    const draftId = await addWorkflow(seed.tenantId, 'draft');
    const res = await call(admin, 'POST', releasePath(seed.tenantId), {
      items: [
        { activityId: ok.id, departmentId: seed.worksId, deadlineDays: 7, workflowId: null },
        { activityId: bad.id, departmentId: seed.worksId, deadlineDays: 7, workflowId: draftId },
      ],
    });
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'workflow_not_published', activityId: bad.id });
    const list = tenantActivitiesResponseSchema.parse(
      (await call(admin, 'GET', releasePath(seed.tenantId))).json(),
    );
    expect(list.items.some((item) => item.activityId === ok.id)).toBe(false);

    // Secretaria de outra prefeitura não é opção.
    const other = await fx.seedPanelTenant();
    const foreign = await call(admin, 'POST', releasePath(seed.tenantId), {
      items: [
        { activityId: ok.id, departmentId: other.worksId, deadlineDays: 7, workflowId: null },
      ],
    });
    expect(foreign.statusCode).toBe(422);
    expect(foreign.json()).toEqual({ code: 'department_unavailable', activityId: ok.id });
  });

  it('retirar e liberar de novo religa a mesma liberação, sem duplicar', async () => {
    const seed = await fx.seedPanelTenant();
    const activity = await newActivity();
    const created = tenantActivitiesResponseSchema
      .parse(
        (
          await call(admin, 'POST', releasePath(seed.tenantId), {
            items: [
              {
                activityId: activity.id,
                departmentId: seed.worksId,
                deadlineDays: 7,
                workflowId: null,
              },
            ],
          })
        ).json(),
      )
      .items.find((item) => item.activityId === activity.id)!;
    const withdrawn = await call(
      admin,
      'PATCH',
      `${releasePath(seed.tenantId)}/${created.categoryId}`,
      { active: false },
    );
    expect(withdrawn.statusCode, withdrawn.body).toBe(200);
    expect(tenantActivitySchema.parse(withdrawn.json()).active).toBe(false);

    const again = await call(admin, 'POST', releasePath(seed.tenantId), {
      items: [
        { activityId: activity.id, departmentId: seed.lightsId, deadlineDays: 2, workflowId: null },
      ],
    });
    expect(again.statusCode, again.body).toBe(201);
    const rows = await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .select({
          id: categories.id,
          active: categories.active,
          departmentId: categories.departmentId,
        })
        .from(categories)
        .where(and(eq(categories.tenantId, seed.tenantId), eq(categories.activityId, activity.id))),
    );
    expect(rows).toEqual([{ id: created.categoryId, active: true, departmentId: seed.lightsId }]);
    expect(await auditOf(seed.tenantId, created.categoryId)).toEqual([
      'tenant_activity.release',
      'tenant_activity.withdraw',
      'tenant_activity.release',
    ]);
  });

  it('as URLs dos links são só https e só para os campos de link do formulário', async () => {
    const seed = await fx.seedPanelTenant();
    const fieldId = randomUUID();
    const activity = await newActivity(fieldId);
    const release = tenantActivitiesResponseSchema
      .parse(
        (
          await call(admin, 'POST', releasePath(seed.tenantId), {
            items: [
              {
                activityId: activity.id,
                departmentId: seed.worksId,
                deadlineDays: 7,
                workflowId: null,
              },
            ],
          })
        ).json(),
      )
      .items.find((item) => item.activityId === activity.id)!;
    expect(release.missingLinks).toEqual([fieldId]);
    const path = `${releasePath(seed.tenantId)}/${release.categoryId}`;

    const http = await call(admin, 'PATCH', path, { linkUrls: { [fieldId]: 'http://x.gov.br' } });
    expect(http.statusCode).toBe(400);
    const unknown = randomUUID();
    const stray = await call(admin, 'PATCH', path, {
      linkUrls: { [unknown]: 'https://x.gov.br' },
    });
    expect(stray.statusCode).toBe(422);
    expect(stray.json()).toEqual({ code: 'link_field_invalid', fieldIds: [unknown] });

    const saved = await call(admin, 'PATCH', path, {
      linkUrls: { [fieldId]: 'https://iptu.cidade.gov.br/segunda-via' },
      deadlineDays: 4,
    });
    expect(saved.statusCode, saved.body).toBe(200);
    expect(tenantActivitySchema.parse(saved.json())).toMatchObject({
      deadlineDays: 4,
      links: [
        { fieldId, label: 'Emitir segunda via', url: 'https://iptu.cidade.gov.br/segunda-via' },
      ],
      missingLinks: [],
    });
    expect(await auditOf(seed.tenantId, release.categoryId)).toEqual([
      'tenant_activity.release',
      'tenant_activity.update',
    ]);
  });

  it('religar a liberação de atividade excluída do catálogo é recusado; suporte não grava', async () => {
    const seed = await fx.seedPanelTenant();
    const activity = await newActivity();
    const release = tenantActivitiesResponseSchema
      .parse(
        (
          await call(admin, 'POST', releasePath(seed.tenantId), {
            items: [
              {
                activityId: activity.id,
                departmentId: seed.worksId,
                deadlineDays: 7,
                workflowId: null,
              },
            ],
          })
        ).json(),
      )
      .items.find((item) => item.activityId === activity.id)!;
    await call(admin, 'PATCH', `/backoffice/catalog/activities/${activity.id}`, { active: false });
    const path = `${releasePath(seed.tenantId)}/${release.categoryId}`;
    const relink = await call(admin, 'PATCH', path, { active: true });
    expect(relink.statusCode).toBe(409);
    expect(relink.json()).toEqual({ code: 'activity_inactive' });

    const denied = await call(support, 'PATCH', path, { deadlineDays: 3 });
    expect(denied.statusCode).toBe(403);
    const missing = await call(admin, 'GET', releasePath(randomUUID()));
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ code: 'tenant_not_found' });
  });
});
