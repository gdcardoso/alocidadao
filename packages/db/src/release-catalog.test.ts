import { randomInt } from 'node:crypto';
import { BURACO_TEMPLATE_NAME, SEED_ACTIVITIES } from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, withContext } from './client.js';
import { releaseCatalog } from './release-catalog.js';
import {
  activities,
  categories,
  departments,
  tenants,
  workflows,
  workflowTemplates,
  workflowTemplateVersions,
  workflowVersions,
} from './schema.js';
import { TEST_OWNER_URL } from './test/urls.js';

// Liberação do catálogo para as prefeituras de teste (RF-42): secretaria sugerida ligada na hora,
// workflow do Buraco em Pavimentação e Vias, e rodar de novo sem duplicar.

const owner = createDatabase(TEST_OWNER_URL);

let tenantId: string;
let pavingWorkflowId: string;

beforeAll(async () => {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({
      name: 'Município Liberação',
      displayName: 'Prefeitura Liberação',
      city: 'Liberação',
      state: 'GO',
      ibgeCode: String(randomInt(5_300_000, 5_399_999)),
      status: 'active',
    })
    .returning();
  tenantId = tenant!.id;
  await withContext(owner.db, { tenantId }, async (tx) => {
    await tx.insert(departments).values({ tenantId, name: 'Prefeitura', kind: 'central' });
    // Workflow aplicado a partir do modelo "Buraco na via", com versão publicada.
    const [template] = await tx
      .select({ versionId: workflowTemplateVersions.id })
      .from(workflowTemplates)
      .innerJoin(
        workflowTemplateVersions,
        eq(workflowTemplateVersions.templateId, workflowTemplates.id),
      )
      .where(eq(workflowTemplates.name, BURACO_TEMPLATE_NAME))
      .limit(1);
    const [wf] = await tx
      .insert(workflows)
      .values({ tenantId, name: 'Buraco na via', sourceTemplateVersionId: template!.versionId })
      .returning();
    pavingWorkflowId = wf!.id;
    await tx
      .insert(workflowVersions)
      .values({ tenantId, workflowId: wf!.id, versionNumber: 1, status: 'published' });
  });
});

afterAll(async () => {
  await owner.pool.end();
});

async function releases() {
  return withContext(owner.db, { tenantId }, (tx) =>
    tx
      .select({
        id: categories.id,
        name: categories.name,
        active: categories.active,
        department: departments.name,
        workflowId: categories.workflowId,
        deadline: categories.defaultDeadlineDays,
      })
      .from(categories)
      .innerJoin(departments, eq(departments.id, categories.departmentId))
      .where(eq(categories.tenantId, tenantId)),
  );
}

describe('releaseCatalog com as secretarias sugeridas', () => {
  it('libera as 39 atividades, liga as secretarias e usa o workflow do Buraco', async () => {
    const result = await withContext(owner.db, { tenantId }, (tx) =>
      releaseCatalog(tx, tenantId, { departments: { mode: 'suggested' } }),
    );
    expect(result.released).toBe(SEED_ACTIVITIES.length);
    expect(result.linkedDepartments.length).toBeGreaterThan(5);

    const rows = await releases();
    expect(rows).toHaveLength(SEED_ACTIVITIES.length);
    for (const seed of SEED_ACTIVITIES) {
      const row = rows.find((item) => item.name === seed.name)!;
      expect(row, seed.name).toMatchObject({
        active: true,
        department: seed.department,
        deadline: 7,
      });
      expect(row.workflowId, seed.name).toBe(
        seed.name === 'Pavimentação e Vias' ? pavingWorkflowId : null,
      );
    }
  });

  it('rodar de novo não duplica; a liberação retirada é religada', async () => {
    const [paving] = (await releases()).filter((row) => row.name === 'Pavimentação e Vias');
    await withContext(owner.db, { tenantId }, (tx) =>
      tx
        .update(categories)
        .set({ active: false })
        .where(and(eq(categories.tenantId, tenantId), eq(categories.id, paving!.id))),
    );
    const result = await withContext(owner.db, { tenantId }, (tx) =>
      releaseCatalog(tx, tenantId, { departments: { mode: 'suggested' } }),
    );
    expect(result).toEqual({
      released: 0,
      reactivated: 1,
      unchanged: SEED_ACTIVITIES.length - 1,
      linkedDepartments: [],
    });
    const rows = await releases();
    expect(rows).toHaveLength(SEED_ACTIVITIES.length);
    expect(rows.find((row) => row.id === paving!.id)?.active).toBe(true);
  });

  it('a atividade criada depois pela equipe não entra (só o catálogo da planilha)', async () => {
    const [created] = await owner.db
      .insert(activities)
      .values({ name: `Atividade nova ${randomInt(1_000_000)}` })
      .returning();
    await withContext(owner.db, { tenantId }, (tx) =>
      releaseCatalog(tx, tenantId, { departments: { mode: 'suggested' } }),
    );
    const [count] = await withContext(owner.db, { tenantId }, (tx) =>
      tx
        .select({ n: sql<number>`count(*)::int` })
        .from(categories)
        .where(and(eq(categories.tenantId, tenantId), eq(categories.activityId, created!.id))),
    );
    expect(count!.n).toBe(0);
  });
});
