import { createDatabase, schema, withContext } from '@alocidadao/db';
import { stationRowSchema, stationsResponseSchema } from '@alocidadao/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const { staffAuditEvents, workflowSteps, workflowVersions, workflows } = schema;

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

describe('postos no backoffice', () => {
  it('support can read stations but gets 403 admin_only on writes', async () => {
    const seed = await fx.seedPanelTenant();
    const supportId = await fx.newStaff('support');
    const headers = await staffAuthHeader(appDb.db, supportId);

    const list = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
    });
    expect(list.statusCode).toBe(200);
    expect(stationsResponseSchema.parse(list.json()).items.length).toBeGreaterThanOrEqual(2);

    const create = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { name: 'Saúde' },
    });
    expect(create.statusCode).toBe(403);
    expect(create.json()).toEqual({ code: 'admin_only' });

    const patch = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
      headers,
      payload: { name: 'Obras 2' },
    });
    expect(patch.statusCode).toBe(403);
  });

  it('admin creates, promotes central atomically, and blocks deactivation when used in published workflow', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);

    const createdCentral = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/stations`,
      headers,
      payload: { name: 'Central 156', description: 'Triagem central', kind: 'central' },
    });
    expect(createdCentral.statusCode).toBe(201);
    const central = stationRowSchema.parse(createdCentral.json());
    expect(central.kind).toBe('central');

    // Promover outro posto para central rebaixa o anterior atomicamente
    const promoted = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
      headers,
      payload: { kind: 'central' },
    });
    expect(promoted.statusCode).toBe(200);
    expect(stationRowSchema.parse(promoted.json()).kind).toBe('central');

    const listed = stationsResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/backoffice/tenants/${seed.tenantId}/stations`,
          headers,
        })
      ).json(),
    );
    expect(listed.items.find((s) => s.id === central.id)?.kind).toBe('regular');
    expect(listed.items.find((s) => s.id === seed.worksId)?.kind).toBe('central');

    // Não permite desativar o posto central
    const deactivateCentral = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
      headers,
      payload: { active: false },
    });
    expect(deactivateCentral.statusCode).toBe(409);
    expect(deactivateCentral.json()).toEqual({ code: 'cannot_deactivate_central' });

    // Usa central (agora regular) num workflow publicado -> bloqueia desativação com station_in_use
    await withContext(owner.db, { tenantId: seed.tenantId }, async (tx) => {
      const [wf] = await tx
        .insert(workflows)
        .values({ tenantId: seed.tenantId, name: 'Fluxo Teste Posto' })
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
        departmentId: central.id,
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
      url: `/backoffice/tenants/${seed.tenantId}/stations/${central.id}`,
      headers,
      payload: { active: false },
    });
    expect(blocked.statusCode).toBe(409);
    expect(blocked.json()).toEqual({ code: 'station_in_use' });

    // Posto sem uso em workflow publicado pode ser desativado e reativado
    const off = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.lightsId}`,
      headers,
      payload: { active: false },
    });
    expect(off.statusCode).toBe(200);
    expect(stationRowSchema.parse(off.json()).active).toBe(false);

    const on = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.lightsId}`,
      headers,
      payload: { active: true },
    });
    expect(on.statusCode).toBe(200);
    expect(stationRowSchema.parse(on.json()).active).toBe(true);

    const audits = await withContext(owner.db, { tenantId: seed.tenantId }, (tx) =>
      tx
        .select({ action: staffAuditEvents.action })
        .from(staffAuditEvents)
        .where(eq(staffAuditEvents.tenantId, seed.tenantId)),
    );
    expect(audits.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        'station.create',
        'station.update',
        'station.deactivate',
        'station.reactivate',
      ]),
    );
  });
});
