import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import { stationRowSchema, stationsResponseSchema } from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const {
  categories,
  departmentCatalog,
  departments,
  staffAuditEvents,
  workflowSteps,
  workflowVersions,
  workflows,
} = schema;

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

async function catalogEntry(name: string, active = true) {
  const [row] = await owner.db
    .insert(departmentCatalog)
    .values({ name, origin: 'created', active })
    .returning();
  return row!;
}

async function entryByName(name: string) {
  const [row] = await owner.db
    .select()
    .from(departmentCatalog)
    .where(eq(departmentCatalog.nameKey, sql`department_name_key(${name})`));
  return row;
}

async function auditActions(tenantId: string) {
  return owner.db
    .select({ action: staffAuditEvents.action, targetId: staffAuditEvents.targetId })
    .from(staffAuditEvents)
    .where(eq(staffAuditEvents.tenantId, tenantId));
}

async function adminHeaders() {
  return staffAuthHeader(appDb.db, await fx.newStaff('admin'));
}

const unique = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

describe('secretarias da prefeitura no backoffice', () => {
  it('suporte lê as secretarias (com o catálogo de cada uma), mas não escreve', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, await fx.newStaff('support'));

    const list = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
    });
    expect(list.statusCode).toBe(200);
    const works = stationsResponseSchema
      .parse(list.json())
      .items.find((s) => s.id === seed.worksId);
    expect(works?.catalogId).toBe((await entryByName('Obras'))!.id);

    for (const call of [
      { method: 'POST' as const, url: 'stations', payload: { name: unique('Saúde') } },
      { method: 'PATCH' as const, url: `stations/${seed.worksId}`, payload: { active: false } },
    ]) {
      const response = await app.inject({
        method: call.method,
        url: `/backoffice/tenants/${seed.tenantId}/${call.url}`,
        headers,
        payload: call.payload,
      });
      expect(response.statusCode).toBe(403);
      expect(response.json()).toEqual({ code: 'admin_only' });
    }
  });

  it('liga várias do catálogo de uma vez, religa a desligada e ignora a já ligada', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await adminHeaders();
    const health = (await entryByName('Saúde'))!;
    const culture = (await entryByName('Cultura'))!;
    const worksEntry = (await entryByName('Obras'))!;

    // Desliga Iluminação antes (sem categoria ativa), para religar junto.
    await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .update(categories)
        .set({ active: false })
        .where(eq(categories.departmentId, seed.lightsId)),
    );
    const off = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.lightsId}`,
      headers,
      payload: { active: false },
    });
    expect(off.statusCode).toBe(200);
    const lightsEntry = stationRowSchema.parse(off.json()).catalogId!;

    const linked = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { catalogIds: [health.id, culture.id, worksEntry.id, lightsEntry, health.id] },
    });
    expect(linked.statusCode).toBe(201);
    const items = stationsResponseSchema.parse(linked.json()).items;
    expect(items.map((s) => s.name).toSorted()).toEqual(['Cultura', 'Iluminação', 'Saúde']);
    expect(items.every((s) => s.active && s.kind === 'regular')).toBe(true);
    // Religada: a mesma secretaria de antes, com o que já tinha.
    expect(items.find((s) => s.name === 'Iluminação')).toMatchObject({
      id: seed.lightsId,
      categoryCount: 1,
    });

    const audits = await auditActions(seed.tenantId);
    const links = audits.filter((a) => a.action === 'station.link').map((a) => a.targetId);
    expect(links.toSorted()).toEqual(items.map((s) => s.id).toSorted());
    expect(audits.some((a) => a.action === 'station.unlink' && a.targetId === seed.lightsId)).toBe(
      true,
    );
  });

  it('cria secretaria nova: entra no catálogo e já fica ligada', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await adminHeaders();
    const name = unique('Assuntos Fundiários');

    const created = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { name, description: 'Regularização de lotes' },
    });
    expect(created.statusCode).toBe(201);
    const [row] = stationsResponseSchema.parse(created.json()).items;
    const entry = (await entryByName(name))!;
    expect(row).toMatchObject({ name, catalogId: entry.id, description: 'Regularização de lotes' });
    expect(entry.origin).toBe('created');

    // O mesmo nome, com outra grafia, diz qual entrada já existe.
    const again = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { name: `  ${name.toUpperCase()} ` },
    });
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({
      code: 'catalog_name_taken',
      catalogId: entry.id,
      catalogActive: true,
    });
    // A descrição da secretaria nova vale também como descrição geral no catálogo.
    expect(entry.description).toBe('Regularização de lotes');

    const reserved = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { name: 'Prefeitura' },
    });
    expect(reserved.statusCode).toBe(409);
    expect(reserved.json()).toEqual({ code: 'reserved_name' });
  });

  it('não liga entrada desativada nem inexistente', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await adminHeaders();
    const inactive = await catalogEntry(unique('Extinta'), false);

    for (const [catalogId, code] of [
      [inactive.id, 'catalog_entry_inactive'],
      [randomUUID(), 'catalog_entry_not_found'],
    ] as const) {
      const response = await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/stations`,
        headers,
        payload: { catalogIds: [catalogId] },
      });
      expect(response.statusCode).toBe(409);
      expect(response.json()).toEqual({ code });
    }

    // O lote é atômico: uma entrada inválida não deixa ligar as outras.
    const culture = (await entryByName('Cultura'))!;
    const batch = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { catalogIds: [culture.id, inactive.id] },
    });
    expect(batch.statusCode).toBe(409);
    const linked = await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .select()
        .from(departments)
        .where(and(eq(departments.tenantId, seed.tenantId), eq(departments.catalogId, culture.id))),
    );
    expect(linked).toEqual([]);
    expect((await auditActions(seed.tenantId)).filter((a) => a.action === 'station.link')).toEqual(
      [],
    );
  });

  it('desligar em uso é recusado com as quatro contagens; sem uso, desliga', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await adminHeaders();
    await fx.addTeam(seed.tenantId, { departmentId: seed.worksId, name: 'Equipe Obras' });
    await fx.newManager(seed.tenantId, [seed.worksId]);
    await withContext(owner.db, { tenantId: seed.tenantId }, async (tx) => {
      const [wf] = await tx
        .insert(workflows)
        .values({ tenantId: seed.tenantId, name: 'Fluxo Obras' })
        .returning();
      const [ver] = await tx
        .insert(workflowVersions)
        .values({
          tenantId: seed.tenantId,
          workflowId: wf!.id,
          versionNumber: 1,
          status: 'draft',
        })
        .returning();
      await tx.insert(workflowSteps).values({
        tenantId: seed.tenantId,
        versionId: ver!.id,
        key: 'triagem',
        name: 'Triagem',
        stepType: 'review',
        departmentId: seed.worksId,
        publicStatus: 'open',
        isInitial: true,
        sortOrder: 0,
      });
      await tx
        .update(workflowVersions)
        .set({ status: 'published', publishedAt: new Date() })
        .where(eq(workflowVersions.id, ver!.id));
    });

    const blocked = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
      headers,
      payload: { active: false },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toEqual({
      code: 'station_in_use',
      inUse: { categories: 1, teams: 1, managers: 1, publishedWorkflows: 1 },
    });
    // A linha traz as mesmas quatro contagens: o backoffice recusa antes do clique.
    const listed = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
    });
    expect(
      stationsResponseSchema.parse(listed.json()).items.find((s) => s.id === seed.worksId),
    ).toMatchObject({
      activeCategoryCount: 1,
      teamCount: 1,
      managerCount: 1,
      publishedWorkflowCount: 1,
    });

    // Iluminação: só a categoria; desativada a categoria, desliga.
    const lights = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.lightsId}`,
      headers,
      payload: { active: false },
    });
    expect(lights.json()).toEqual({
      code: 'station_in_use',
      inUse: { categories: 1, teams: 0, managers: 0, publishedWorkflows: 0 },
    });
    await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .update(categories)
        .set({ active: false })
        .where(eq(categories.departmentId, seed.lightsId)),
    );
    const off = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.lightsId}`,
      headers,
      payload: { active: false },
    });
    expect(off.statusCode).toBe(200);
    expect(stationRowSchema.parse(off.json()).active).toBe(false);
  });

  it('equipe desativada não prende a secretaria nem conta na lista (#23)', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await adminHeaders();
    const teamId = await fx.addTeam(seed.tenantId, { departmentId: seed.lightsId, name: 'Luz' });
    await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .update(categories)
        .set({ active: false })
        .where(eq(categories.departmentId, seed.lightsId)),
    );
    const unlink = () =>
      app.inject({
        method: 'PATCH',
        url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.lightsId}`,
        headers,
        payload: { active: false },
      });

    const blocked = await unlink();
    expect(blocked.json()).toEqual({
      code: 'station_in_use',
      inUse: { categories: 0, teams: 1, managers: 0, publishedWorkflows: 0 },
    });

    await fx.deactivateTeam(seed.tenantId, teamId);
    const list = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
    });
    const lights = list.json().items.find((row: { id: string }) => row.id === seed.lightsId);
    expect(lights.teamCount).toBe(0);

    const off = await unlink();
    expect(off.statusCode).toBe(200);
    expect(stationRowSchema.parse(off.json()).active).toBe(false);
  });

  it('nome só muda na central; nas demais vem do catálogo; sem promoção a central', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await adminHeaders();
    const central = await withContext(owner.db, { tenantId: seed.tenantId }, async (tx) => {
      const [existing] = await tx
        .select()
        .from(departments)
        .where(and(eq(departments.tenantId, seed.tenantId), eq(departments.kind, 'central')));
      if (existing) return existing;
      const [row] = await tx
        .insert(departments)
        .values({ tenantId: seed.tenantId, name: 'Prefeitura', kind: 'central' })
        .returning();
      return row!;
    });

    const rename = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
      headers,
      payload: { name: 'Obras e Urbanismo' },
    });
    expect(rename.statusCode).toBe(409);
    expect(rename.json()).toEqual({ code: 'name_from_catalog' });

    const description = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
      headers,
      payload: { name: 'Obras', description: 'Zona norte' },
    });
    expect(description.statusCode).toBe(200);
    expect(stationRowSchema.parse(description.json())).toMatchObject({
      name: 'Obras',
      description: 'Zona norte',
    });

    const centralName = unique('Gabinete');
    const renamedCentral = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${central.id}`,
      headers,
      payload: { name: centralName },
    });
    expect(renamedCentral.statusCode).toBe(200);
    expect(stationRowSchema.parse(renamedCentral.json())).toMatchObject({
      name: centralName,
      kind: 'central',
      catalogId: null,
    });

    const deactivateCentral = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${central.id}`,
      headers,
      payload: { active: false },
    });
    expect(deactivateCentral.json()).toEqual({ code: 'cannot_deactivate_central' });

    for (const [method, url, payload] of [
      ['PATCH', `stations/${seed.worksId}`, { kind: 'central' }],
      ['POST', 'stations', { name: unique('Central 156'), kind: 'central' }],
    ] as const) {
      const response = await app.inject({
        method,
        url: `/backoffice/tenants/${seed.tenantId}/${url}`,
        headers,
        payload,
      });
      expect(response.statusCode).toBe(400);
    }
  });
});
