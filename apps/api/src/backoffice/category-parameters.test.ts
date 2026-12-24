import { randomUUID } from 'node:crypto';
import { createDatabase, schema, withContext } from '@alocidadao/db';
import { categoryRowSchema } from '@alocidadao/shared';
import { and, eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader, staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Raio de duplicidade por categoria (#12): só o Admin da plataforma altera, no backoffice; o painel
// da prefeitura deixa de gravar o raio.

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

async function patchRadius(staffId: string, tenantId: string, categoryId: string, body: unknown) {
  return app.inject({
    method: 'PATCH',
    url: `/backoffice/tenants/${tenantId}/categories/${categoryId}/cluster-radius`,
    headers: await staffAuthHeader(appDb.db, staffId),
    payload: body as Record<string, unknown>,
  });
}

async function radiusOf(tenantId: string, categoryId: string) {
  const [row] = await withContext(owner.db, { tenantId }, (tx) =>
    tx
      .select({ clusterRadiusM: categories.clusterRadiusM })
      .from(categories)
      .where(eq(categories.id, categoryId)),
  );
  return row!.clusterRadiusM;
}

async function radiusAudits(tenantId: string) {
  return owner.db
    .select({
      targetId: staffAuditEvents.targetId,
      details: staffAuditEvents.details,
    })
    .from(staffAuditEvents)
    .where(
      and(
        eq(staffAuditEvents.tenantId, tenantId),
        eq(staffAuditEvents.action, 'category.cluster_radius_update'),
      ),
    );
}

describe('PATCH /backoffice/tenants/:id/categories/:categoryId/cluster-radius', () => {
  it('o Admin altera o raio, a resposta traz a categoria e a auditoria guarda antes e depois', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');

    const res = await patchRadius(adminId, seed.tenantId, seed.potholeId, { clusterRadiusM: 35 });

    expect(res.statusCode).toBe(200);
    expect(categoryRowSchema.parse(res.json())).toMatchObject({
      id: seed.potholeId,
      name: 'Buraco',
      clusterRadiusM: 35,
    });
    expect(await radiusOf(seed.tenantId, seed.potholeId)).toBe(35);
    // A outra categoria não muda.
    expect(await radiusOf(seed.tenantId, seed.lampId)).toBe(50);
    expect(await radiusAudits(seed.tenantId)).toEqual([
      { targetId: seed.potholeId, details: { fromRadiusM: 50, toRadiusM: 35 } },
    ]);
  });

  it('salvar o mesmo raio responde 200 sem nova auditoria', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');

    const res = await patchRadius(adminId, seed.tenantId, seed.potholeId, { clusterRadiusM: 50 });

    expect(res.statusCode).toBe(200);
    expect(await radiusAudits(seed.tenantId)).toEqual([]);
  });

  it('o suporte recebe 403 e o raio não muda', async () => {
    const seed = await fx.seedPanelTenant();
    const supportId = await fx.newStaff('support');

    const res = await patchRadius(supportId, seed.tenantId, seed.potholeId, { clusterRadiusM: 35 });

    expect(res.statusCode).toBe(403);
    expect(await radiusOf(seed.tenantId, seed.potholeId)).toBe(50);
  });

  it('categoria de outra prefeitura é 404 category_not_found; prefeitura que não existe é 404 tenant_not_found', async () => {
    const seed = await fx.seedPanelTenant();
    const other = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');

    const foreign = await patchRadius(adminId, seed.tenantId, other.potholeId, {
      clusterRadiusM: 35,
    });
    expect(foreign.statusCode).toBe(404);
    expect(foreign.json()).toEqual({ code: 'category_not_found' });
    expect(await radiusOf(other.tenantId, other.potholeId)).toBe(50);

    const missing = await patchRadius(adminId, randomUUID(), seed.potholeId, {
      clusterRadiusM: 35,
    });
    expect(missing.statusCode).toBe(404);
    expect(missing.json()).toEqual({ code: 'tenant_not_found' });
  });

  it('raio fora de 1 a 500 ou fracionado é 400', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    for (const clusterRadiusM of [0, 501, 20.5]) {
      const res = await patchRadius(adminId, seed.tenantId, seed.potholeId, { clusterRadiusM });
      expect(res.statusCode).toBe(400);
    }
    expect(await radiusOf(seed.tenantId, seed.potholeId)).toBe(50);
  });
});

describe('painel da prefeitura não grava o raio', () => {
  it('criar categoria ignora o raio enviado e usa o padrão; editar só o raio é 400', async () => {
    const seed = await fx.seedPanelTenant();
    const tenantAdminId = await fx.newAdmin(seed.tenantId);
    const headers = await panelAuthHeader(appDb.db, tenantAdminId, seed.tenantId);

    const created = await app.inject({
      method: 'POST',
      url: '/panel/categories',
      headers,
      payload: {
        name: 'Calçada quebrada',
        icon: 'construction',
        iconGroup: 'infrastructure',
        departmentId: seed.worksId,
        defaultDeadlineDays: 7,
        clusterRadiusM: 400,
        active: true,
      },
    });
    expect(created.statusCode).toBe(201);
    const createdId = categoryRowSchema.parse(created.json()).id;
    expect(await radiusOf(seed.tenantId, createdId)).toBe(20);

    const onlyRadius = await app.inject({
      method: 'PATCH',
      url: `/panel/categories/${seed.potholeId}`,
      headers,
      payload: { clusterRadiusM: 400 },
    });
    expect(onlyRadius.statusCode).toBe(400);

    const withName = await app.inject({
      method: 'PATCH',
      url: `/panel/categories/${seed.potholeId}`,
      headers,
      payload: { name: 'Buraco na pista', clusterRadiusM: 400 },
    });
    expect(withName.statusCode).toBe(200);
    expect(await radiusOf(seed.tenantId, seed.potholeId)).toBe(50);
  });
});
