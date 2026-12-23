import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import { catalogEntrySchema, departmentCatalogResponseSchema } from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader, staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const { departments, staffAuditEvents } = schema;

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

const unique = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

async function create(headers: Record<string, string>, name: string) {
  return app.inject({
    method: 'POST',
    url: '/backoffice/department-catalog',
    headers,
    payload: { name },
  });
}

describe('catálogo de secretarias no backoffice', () => {
  it('a equipe lê o catálogo com quantas prefeituras usam cada entrada', async () => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, await fx.newStaff('support'));
    const list = await app.inject({
      method: 'GET',
      url: '/backoffice/department-catalog',
      headers,
    });
    expect(list.statusCode).toBe(200);
    const items = departmentCatalogResponseSchema.parse(list.json()).items;
    const works = items.find((e) => e.name === 'Obras')!;
    expect(works.origin).toBe('base');
    // Ao menos a prefeitura desta fixture tem Obras ligada.
    expect(works.tenantCount).toBeGreaterThanOrEqual(1);
    expect(items.filter((e) => e.origin === 'base')).toHaveLength(30);
    expect(seed.worksId).toBeDefined();
  });

  it('suporte e prefeitura não escrevem; sem login, 401', async () => {
    const support = await staffAuthHeader(appDb.db, await fx.newStaff('support'));
    const denied = await create(support, unique('Negada'));
    expect(denied.statusCode).toBe(403);
    expect(denied.json()).toEqual({ code: 'admin_only' });

    const seed = await fx.seedPanelTenant();
    const tenantAdmin = await panelAuthHeader(
      appDb.db,
      await fx.newAdmin(seed.tenantId),
      seed.tenantId,
    );
    const manager = await panelAuthHeader(
      appDb.db,
      await fx.newManager(seed.tenantId, [seed.worksId]),
      seed.tenantId,
    );
    const catalog = departmentCatalogResponseSchema.parse(
      (
        await app.inject({ method: 'GET', url: '/backoffice/department-catalog', headers: support })
      ).json(),
    );
    const anyEntry = catalog.items[0]!.id;
    for (const headers of [tenantAdmin, manager]) {
      for (const call of [
        { method: 'GET' as const, url: '/backoffice/department-catalog' },
        {
          method: 'POST' as const,
          url: '/backoffice/department-catalog',
          payload: { name: unique('X') },
        },
        {
          method: 'PATCH' as const,
          url: `/backoffice/department-catalog/${anyEntry}`,
          payload: { description: 'x' },
        },
      ]) {
        const response = await app.inject({ ...call, headers });
        expect(response.statusCode, `${call.method} ${call.url}`).toBe(403);
      }
    }
    const supportPatch = await app.inject({
      method: 'PATCH',
      url: `/backoffice/department-catalog/${anyEntry}`,
      headers: support,
      payload: { description: 'pelo suporte' },
    });
    expect(supportPatch.statusCode).toBe(403);
    expect(supportPatch.json()).toEqual({ code: 'admin_only' });
    const anonymous = await app.inject({ method: 'GET', url: '/backoffice/department-catalog' });
    expect(anonymous.statusCode).toBe(401);
  });

  it('admin cria, renomeia (vale para todas as prefeituras), desativa e reativa', async () => {
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);
    const name = unique('Juventude');

    const created = await create(headers, name);
    expect(created.statusCode).toBe(201);
    const entry = catalogEntrySchema.parse(created.json());
    expect(entry).toMatchObject({ name, origin: 'created', active: true, tenantCount: 0 });

    // Duas prefeituras ligam a entrada.
    const tenants = [await fx.seedPanelTenant(), await fx.seedPanelTenant()];
    for (const t of tenants) {
      await withContext(owner.db, { tenantId: t.tenantId }, (tx) =>
        tx.insert(departments).values({ tenantId: t.tenantId, name, catalogId: entry.id }),
      );
    }

    const renamedTo = unique('Juventude e Cidadania');
    const renamed = await app.inject({
      method: 'PATCH',
      url: `/backoffice/department-catalog/${entry.id}`,
      headers,
      payload: { name: renamedTo, description: 'Políticas para jovens' },
    });
    expect(renamed.statusCode).toBe(200);
    expect(catalogEntrySchema.parse(renamed.json())).toMatchObject({
      name: renamedTo,
      description: 'Políticas para jovens',
      tenantCount: 2,
    });
    for (const t of tenants) {
      const [row] = await withContext(owner.db, { tenantId: t.tenantId }, (tx) =>
        tx
          .select({ name: departments.name })
          .from(departments)
          .where(and(eq(departments.tenantId, t.tenantId), eq(departments.catalogId, entry.id))),
      );
      expect(row!.name).toBe(renamedTo);
    }

    // Ligada em prefeituras: não desativa.
    const inUse = await app.inject({
      method: 'PATCH',
      url: `/backoffice/department-catalog/${entry.id}`,
      headers,
      payload: { active: false },
    });
    expect(inUse.statusCode).toBe(409);
    expect(inUse.json()).toEqual({ code: 'catalog_in_use' });

    // Desligada nas duas, desativa e reativa.
    for (const t of tenants) {
      await withContext(owner.db, { tenantId: t.tenantId }, (tx) =>
        tx
          .update(departments)
          .set({ active: false })
          .where(and(eq(departments.tenantId, t.tenantId), eq(departments.catalogId, entry.id))),
      );
    }
    for (const active of [false, true]) {
      const response = await app.inject({
        method: 'PATCH',
        url: `/backoffice/department-catalog/${entry.id}`,
        headers,
        payload: { active },
      });
      expect(response.statusCode).toBe(200);
      expect(catalogEntrySchema.parse(response.json())).toMatchObject({ active, tenantCount: 0 });
    }

    const audits = await owner.db
      .select({ action: staffAuditEvents.action, tenantId: staffAuditEvents.tenantId })
      .from(staffAuditEvents)
      .where(
        and(eq(staffAuditEvents.staffUserId, adminId), eq(staffAuditEvents.targetId, entry.id)),
      );
    expect(audits.map((a) => a.action).toSorted()).toEqual([
      'department_catalog.create',
      'department_catalog.deactivate',
      'department_catalog.reactivate',
      'department_catalog.update',
    ]);
    expect(audits.every((a) => a.tenantId === null)).toBe(true);
  });

  it('recusas: nome repetido (com a entrada), nome de central e entrada inexistente', async () => {
    const headers = await staffAuthHeader(appDb.db, await fx.newStaff('admin'));
    const { id: worksId } = catalogEntrySchema.parse(
      (await app.inject({ method: 'GET', url: '/backoffice/department-catalog', headers }))
        .json()
        .items.find((e: { name: string }) => e.name === 'Obras'),
    );

    const taken = await create(headers, '  óBRAS ');
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({
      code: 'catalog_name_taken',
      catalogId: worksId,
      catalogActive: true,
    });

    // Renomear para o nome da central de uma prefeitura que usa a entrada.
    const seed = await fx.seedPanelTenant();
    const centralName = unique('Gabinete');
    await withContext(owner.db, { tenantId: seed.tenantId }, async (tx) => {
      const [central] = await tx
        .select({ id: departments.id })
        .from(departments)
        .where(and(eq(departments.tenantId, seed.tenantId), eq(departments.kind, 'central')));
      if (central) {
        await tx
          .update(departments)
          .set({ name: centralName })
          .where(eq(departments.id, central.id));
      } else {
        await tx
          .insert(departments)
          .values({ tenantId: seed.tenantId, name: centralName, kind: 'central' });
      }
    });
    const entry = catalogEntrySchema.parse((await create(headers, unique('Esportes'))).json());
    await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx.insert(departments).values({ tenantId: seed.tenantId, name: 'x', catalogId: entry.id }),
    );
    const collides = await app.inject({
      method: 'PATCH',
      url: `/backoffice/department-catalog/${entry.id}`,
      headers,
      payload: { name: centralName },
    });
    expect(collides.statusCode).toBe(409);
    expect(collides.json()).toEqual({ code: 'department_name_taken' });

    // O nome da central não vira entrada do catálogo, nem por renomeação.
    for (const name of ['Prefeitura', '  prefeitura ']) {
      const reserved = await create(headers, name);
      expect(reserved.statusCode).toBe(409);
      expect(reserved.json()).toEqual({ code: 'reserved_name' });
    }
    const renameReserved = await app.inject({
      method: 'PATCH',
      url: `/backoffice/department-catalog/${entry.id}`,
      headers,
      payload: { name: 'PREFEITURA' },
    });
    expect(renameReserved.json()).toEqual({ code: 'reserved_name' });

    // Espaços repetidos no meio do nome são colapsados.
    const spaced = unique('Esporte');
    const created = catalogEntrySchema.parse(
      (await create(headers, spaced.replace(' ', '    '))).json(),
    );
    expect(created.name).toBe(spaced);

    const missing = await app.inject({
      method: 'PATCH',
      url: `/backoffice/department-catalog/${randomUUID()}`,
      headers,
      payload: { active: false },
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ code: 'catalog_entry_not_found' });
  });
});
