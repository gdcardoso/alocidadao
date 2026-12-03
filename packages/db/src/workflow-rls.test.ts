import { randomInt, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, geoPoint, withContext, type Database } from './client.js';
import {
  categories,
  departments,
  memberships,
  occurrenceStepEvents,
  occurrenceWorkflows,
  occurrences,
  tenants,
  users,
  workflowSteps,
  workflowTemplateVersions,
  workflowTemplates,
  workflowTransitions,
  workflowVersions,
  workflows,
} from './schema.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);

const LOCATION = { lat: -23.55, lng: -46.63 };

interface Seed {
  tenantId: string;
  departmentId: string;
  categoryId: string;
  occurrenceId: string;
  defaultWorkflowId: string;
  defaultVersionId: string;
  triagemStepId: string;
  tenantAdminId: string;
  managerId: string;
}

let tenantA: Seed;
let tenantB: Seed;
let platformAdminId: string;
let platformSupportId: string;

async function dbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { message?: string } }).cause;
    return cause?.message ?? (error as Error).message;
  }
  throw new Error('Era esperado que o banco recusasse a operação');
}

async function seedTenant(db: Database, label: string, ibgeCode: string): Promise<Seed> {
  const [tenant] = await db
    .insert(tenants)
    .values({
      name: `Município WF ${label}`,
      displayName: `Prefeitura WF ${label}`,
      city: `WF ${label}`,
      state: 'SP',
      ibgeCode,
      status: 'active',
    })
    .returning();
  const tenantId = tenant!.id;

  const [tenantAdmin] = await db
    .insert(users)
    .values({ name: `Admin ${label}`, phone: `+551197${ibgeCode}` })
    .returning();
  const [manager] = await db
    .insert(users)
    .values({ name: `Gestor ${label}`, phone: `+551198${ibgeCode}` })
    .returning();

  return withContext(db, { tenantId }, async (tx) => {
    await tx.insert(memberships).values([
      { tenantId, userId: tenantAdmin!.id, role: 'tenant_admin' },
      { tenantId, userId: manager!.id, role: 'manager' },
    ]);
    const [department] = await tx
      .insert(departments)
      .values({ tenantId, name: 'Obras', kind: 'regular' })
      .returning();
    const [category] = await tx
      .insert(categories)
      .values({ tenantId, departmentId: department!.id, name: 'Buraco' })
      .returning();
    const [occurrence] = await tx
      .insert(occurrences)
      .values({ tenantId, categoryId: category!.id, location: geoPoint(LOCATION) })
      .returning();

    const [wf] = await tx
      .select({ id: workflows.id })
      .from(workflows)
      .where(eq(workflows.tenantId, tenantId));
    const [ver] = await tx
      .select({ id: workflowVersions.id })
      .from(workflowVersions)
      .where(eq(workflowVersions.workflowId, wf!.id));
    const [triagem] = await tx
      .select({ id: workflowSteps.id })
      .from(workflowSteps)
      .where(eq(workflowSteps.versionId, ver!.id));

    return {
      tenantId,
      departmentId: department!.id,
      categoryId: category!.id,
      occurrenceId: occurrence!.id,
      defaultWorkflowId: wf!.id,
      defaultVersionId: ver!.id,
      triagemStepId: triagem!.id,
      tenantAdminId: tenantAdmin!.id,
      managerId: manager!.id,
    };
  });
}

beforeAll(async () => {
  const codeA = String(randomInt(9_200_000, 9_549_999));
  const codeB = String(randomInt(9_550_000, 9_899_999));
  tenantA = await seedTenant(owner.db, 'A', codeA);
  tenantB = await seedTenant(owner.db, 'B', codeB);
  const [admin] = await owner.db
    .insert(users)
    .values({
      name: 'Platform Admin WF',
      phone: `+551196${randomInt(1_000_000, 9_999_999)}`,
      platformRole: 'admin',
    })
    .returning();
  const [support] = await owner.db
    .insert(users)
    .values({
      name: 'Platform Support WF',
      phone: `+551195${randomInt(1_000_000, 9_999_999)}`,
      platformRole: 'support',
    })
    .returning();
  platformAdminId = admin!.id;
  platformSupportId = support!.id;
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('workflow RLS e guardas no banco', () => {
  it('prefeitura nova já nasce com o workflow padrão publicado pelo trigger', async () => {
    const rows = await withContext(app.db, { tenantId: tenantA.tenantId }, (tx) =>
      tx.select().from(workflows),
    );
    expect(rows).toHaveLength(1);
    expect(rows[0]!.isDefault).toBe(true);
    expect(rows[0]!.name).toBe('Fluxo padrão');
  });

  it('prefeitura e suporte leem mas não escrevem em departments, workflows e templates', async () => {
    const tenantCtx = { tenantId: tenantA.tenantId, userId: tenantA.tenantAdminId };
    const supportCtx = {
      tenantId: tenantA.tenantId,
      userId: platformSupportId,
      platformRole: 'support' as const,
    };

    for (const ctx of [tenantCtx, supportCtx]) {
      expect(
        await dbError(
          withContext(app.db, ctx, (tx) =>
            tx.insert(departments).values({ tenantId: tenantA.tenantId, name: 'Proibido' }),
          ),
        ),
      ).toMatch(/row-level security/);

      expect(
        await dbError(
          withContext(app.db, ctx, (tx) =>
            tx.insert(workflows).values({ tenantId: tenantA.tenantId, name: 'Proibido' }),
          ),
        ),
      ).toMatch(/row-level security/);

      expect(
        await dbError(
          withContext(app.db, ctx, (tx) =>
            tx.insert(workflowTemplates).values({ name: `Proibido-${randomUUID()}` }),
          ),
        ),
      ).toMatch(/row-level security/);
    }

    // Tenant admin não pode alterar categories.workflow_id (nem suporte).
    for (const ctx of [tenantCtx, supportCtx]) {
      expect(
        await dbError(
          withContext(app.db, ctx, (tx) =>
            tx
              .update(categories)
              .set({ workflowId: tenantA.defaultWorkflowId })
              .where(eq(categories.id, tenantA.categoryId)),
          ),
        ),
      ).toMatch(/workflow_admin_only/);
    }

    // Mas tenant_admin ainda edita outros campos da categoria normalmente.
    const updated = await withContext(app.db, tenantCtx, (tx) =>
      tx
        .update(categories)
        .set({ defaultDeadlineDays: 9 })
        .where(eq(categories.id, tenantA.categoryId))
        .returning({ defaultDeadlineDays: categories.defaultDeadlineDays }),
    );
    expect(updated[0]!.defaultDeadlineDays).toBe(9);
  });

  it('platform_admin cria postos, workflows, templates e liga categoria, respeitando isolamento por tenant', async () => {
    const adminCtxA = {
      tenantId: tenantA.tenantId,
      userId: platformAdminId,
      platformRole: 'admin' as const,
    };

    const [station] = await withContext(app.db, adminCtxA, (tx) =>
      tx
        .insert(departments)
        .values({ tenantId: tenantA.tenantId, name: 'Infraestrutura', kind: 'regular' })
        .returning(),
    );
    expect(station!.name).toBe('Infraestrutura');

    // Mesmo platform_admin não grava em outro tenant fora do contexto atual.
    expect(
      await dbError(
        withContext(app.db, adminCtxA, (tx) =>
          tx.insert(departments).values({ tenantId: tenantB.tenantId, name: 'Invasão' }),
        ),
      ),
    ).toMatch(/row-level security/);

    // platform_admin cria workflow + rascunho + etapa + liga na categoria.
    const [wf] = await withContext(app.db, adminCtxA, (tx) =>
      tx
        .insert(workflows)
        .values({ tenantId: tenantA.tenantId, name: 'Buraco custom' })
        .returning(),
    );
    const [draft] = await withContext(app.db, adminCtxA, (tx) =>
      tx
        .insert(workflowVersions)
        .values({ tenantId: tenantA.tenantId, workflowId: wf!.id, versionNumber: 1 })
        .returning(),
    );
    const [step] = await withContext(app.db, adminCtxA, (tx) =>
      tx
        .insert(workflowSteps)
        .values({
          tenantId: tenantA.tenantId,
          versionId: draft!.id,
          key: 'triagem',
          name: 'Triagem',
          stepType: 'review',
          departmentId: station!.id,
          publicStatus: 'open',
          isInitial: true,
        })
        .returning(),
    );
    expect(step!.key).toBe('triagem');

    await withContext(app.db, adminCtxA, (tx) =>
      tx
        .update(categories)
        .set({ workflowId: wf!.id })
        .where(eq(categories.id, tenantA.categoryId)),
    );

    // Template global: admin escreve, suporte lê, prefeitura não vê.
    const [tpl] = await withContext(app.db, adminCtxA, (tx) =>
      tx
        .insert(workflowTemplates)
        .values({ name: `Modelo-${randomUUID()}` })
        .returning(),
    );
    await withContext(app.db, adminCtxA, (tx) =>
      tx.insert(workflowTemplateVersions).values({
        templateId: tpl!.id,
        versionNumber: 1,
        definition: { steps: [], transitions: [] },
        publishedBy: platformAdminId,
      }),
    );

    const supportReads = await withContext(
      app.db,
      { userId: platformSupportId, platformRole: 'support' },
      (tx) => tx.select().from(workflowTemplates).where(eq(workflowTemplates.id, tpl!.id)),
    );
    expect(supportReads).toHaveLength(1);

    const tenantReads = await withContext(app.db, { tenantId: tenantA.tenantId }, (tx) =>
      tx.select().from(workflowTemplates),
    );
    expect(tenantReads).toHaveLength(0);
  });

  it('versão publicada é imutável no banco mesmo para platform_admin', async () => {
    const adminCtxA = {
      tenantId: tenantA.tenantId,
      userId: platformAdminId,
      platformRole: 'admin' as const,
    };

    expect(
      await dbError(
        withContext(app.db, adminCtxA, (tx) =>
          tx
            .update(workflowSteps)
            .set({ name: 'Hack' })
            .where(eq(workflowSteps.id, tenantA.triagemStepId)),
        ),
      ),
    ).toMatch(/workflow_version_immutable/);

    expect(
      await dbError(
        withContext(app.db, adminCtxA, (tx) =>
          tx
            .delete(workflowTransitions)
            .where(eq(workflowTransitions.versionId, tenantA.defaultVersionId)),
        ),
      ),
    ).toMatch(/workflow_version_immutable/);

    expect(
      await dbError(
        withContext(app.db, adminCtxA, (tx) =>
          tx.delete(workflowVersions).where(eq(workflowVersions.id, tenantA.defaultVersionId)),
        ),
      ),
    ).toMatch(/workflow_version_immutable/);
  });

  it('occurrence_step_events é somente inserção e occurrence_workflows isola por prefeitura', async () => {
    const [inst] = await withContext(app.db, { tenantId: tenantA.tenantId }, (tx) =>
      tx
        .insert(occurrenceWorkflows)
        .values({
          tenantId: tenantA.tenantId,
          occurrenceId: tenantA.occurrenceId,
          versionId: tenantA.defaultVersionId,
          currentStepId: tenantA.triagemStepId,
          currentDepartmentId: tenantA.departmentId,
        })
        .returning(),
    );
    const [evt] = await withContext(app.db, { tenantId: tenantA.tenantId }, (tx) =>
      tx
        .insert(occurrenceStepEvents)
        .values({
          tenantId: tenantA.tenantId,
          instanceId: inst!.id,
          occurrenceId: tenantA.occurrenceId,
          toStepId: tenantA.triagemStepId,
          toDepartmentId: tenantA.departmentId,
          eventKind: 'enter',
        })
        .returning(),
    );

    // Tenant B não enxerga nada do Tenant A.
    const cross = await withContext(app.db, { tenantId: tenantB.tenantId }, (tx) =>
      tx.select().from(occurrenceWorkflows),
    );
    expect(cross).toHaveLength(0);

    // UPDATE e DELETE são recusados por permissão na tabela append-only.
    expect(
      await dbError(
        withContext(app.db, { tenantId: tenantA.tenantId }, (tx) =>
          tx.execute(sql`update occurrence_step_events set comment = 'x' where id = ${evt!.id}`),
        ),
      ),
    ).toMatch(/permission denied/);
  });
});
