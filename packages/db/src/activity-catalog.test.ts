import { randomInt, randomUUID } from 'node:crypto';
import {
  LEGACY_CATEGORY_MAP,
  SEED_ACTIVITIES,
  SEED_FORMS,
  SEED_GROUPS,
  SEED_RISK_PROBLEMS,
  formSnapshot,
  problemSnapshot,
  seedProblemNames,
} from '@alocidadao/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, geoPoint, withContext, type DbContext } from './client.js';
import {
  activities,
  activityGroups,
  activityProblems,
  categories,
  departments,
  forms,
  memberships,
  occurrences,
  problems,
  requests,
  tenants,
  users,
} from './schema.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';

// Catálogo de atividades (migrações 0072 e 0073): o catálogo inicial, RLS, a liberação como cópia
// da atividade e o risco da cópia gravada na solicitação.

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);

let tenantA: string;
let tenantB: string;
let departmentA: string;
let departmentB: string;
let citizenId: string;
let adminCtx: DbContext;
let supportCtx: DbContext;
let tenantAdminCtx: DbContext;

/** Nome único no catálogo inteiro (os testes rodam em sequência no mesmo banco). */
function uniqueName(label: string): string {
  return `${label} ${randomUUID().slice(0, 8)}`;
}

async function dbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { message?: string } }).cause;
    return cause?.message ?? (error as Error).message;
  }
  throw new Error('Era esperado que o banco recusasse a operação');
}

async function createTenant(label: string): Promise<string> {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({
      name: `Município Atividades ${label}`,
      displayName: `Prefeitura Atividades ${label}`,
      city: `Atividades ${label}`,
      state: 'GO',
      ibgeCode: String(randomInt(5_300_000, 5_399_999)),
      status: 'active',
    })
    .returning();
  return tenant!.id;
}

async function phoneUser(name: string, platformRole?: 'admin' | 'support') {
  const [user] = await owner.db
    .insert(users)
    .values({ name, phone: `+55119${randomInt(10_000_000, 99_999_999)}`, platformRole })
    .returning();
  return user!.id;
}

async function insertDepartment(tenantId: string, name: string) {
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [row] = await tx.insert(departments).values({ tenantId, name }).returning();
    return row!.id;
  });
}

async function newActivity(overrides: Partial<typeof activities.$inferInsert> = {}) {
  const [row] = await owner.db
    .insert(activities)
    .values({ name: uniqueName('Atividade'), icon: 'bug', clusterRadiusM: 40, ...overrides })
    .returning();
  return row!;
}

async function release(tenantId: string, departmentId: string, activityId: string) {
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [row] = await tx
      .insert(categories)
      .values({ tenantId, departmentId, activityId, name: '' })
      .returning();
    return row!;
  });
}

async function categoryOf(tenantId: string, id: string) {
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [row] = await tx.select().from(categories).where(eq(categories.id, id));
    return row!;
  });
}

beforeAll(async () => {
  tenantA = await createTenant('A');
  tenantB = await createTenant('B');
  departmentA = await insertDepartment(tenantA, 'Obras');
  departmentB = await insertDepartment(tenantB, 'Obras');
  const adminId = await phoneUser('Admin Atividades', 'admin');
  const supportId = await phoneUser('Suporte Atividades', 'support');
  const tenantAdminId = await phoneUser('Admin Prefeitura Atividades');
  citizenId = await phoneUser('Cidadão Atividades');
  await withContext(owner.db, { tenantId: tenantA }, (tx) =>
    tx.insert(memberships).values([
      { tenantId: tenantA, userId: tenantAdminId, role: 'tenant_admin' },
      { tenantId: tenantA, userId: citizenId, role: 'citizen' },
    ]),
  );
  adminCtx = { tenantId: tenantA, userId: adminId, platformRole: 'admin' };
  supportCtx = { tenantId: tenantA, userId: supportId, platformRole: 'support' };
  tenantAdminCtx = { tenantId: tenantA, userId: tenantAdminId };
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('catálogo inicial (0073)', () => {
  it('grava exatamente as categorias internas, os formulários e as atividades do seed', async () => {
    const groups = await owner.db
      .select({ name: activityGroups.name, iconGroup: activityGroups.iconGroup })
      .from(activityGroups)
      .orderBy(asc(activityGroups.createdAt), asc(activityGroups.name));
    for (const group of SEED_GROUPS) expect(groups).toContainEqual(group);

    const formRows = await owner.db.select().from(forms);
    for (const form of SEED_FORMS) {
      const row = formRows.find((item) => item.name === form.name);
      expect(row?.definition, form.name).toEqual(form.definition);
      expect(row?.isDefault, form.name).toBe(Boolean(form.isDefault));
    }

    const problemRows = await owner.db.select().from(problems);
    for (const name of seedProblemNames()) {
      const row = problemRows.find((item) => item.name === name);
      expect(row?.risk, name).toBe(SEED_RISK_PROBLEMS.has(name));
    }

    for (const seed of SEED_ACTIVITIES) {
      const [row] = await owner.db
        .select({
          activity: activities,
          group: activityGroups.name,
          groupColor: activityGroups.iconGroup,
          form: forms.name,
        })
        .from(activities)
        .innerJoin(activityGroups, eq(activityGroups.id, activities.groupId))
        .innerJoin(forms, eq(forms.id, activities.formId))
        .where(eq(activities.name, seed.name));
      expect(row, seed.name).toBeDefined();
      expect(row!.activity).toMatchObject({
        icon: seed.icon,
        iconGroup: row!.groupColor,
        zoneUrban: seed.zones.includes('urban'),
        zoneRural: seed.zones.includes('rural'),
        allowOther: seed.allowOther,
        clusterRadiusM: seed.clusterRadiusM,
        mode: seed.mode ?? 'request',
        origin: 'base',
        active: true,
      });
      expect(row!.group).toBe(seed.group);
      expect(row!.form).toBe(seed.form);
      const linked = await owner.db
        .select({ name: problems.name })
        .from(activityProblems)
        .innerJoin(problems, eq(problems.id, activityProblems.problemId))
        .where(eq(activityProblems.activityId, row!.activity.id))
        .orderBy(asc(activityProblems.position));
      expect(
        linked.map((item) => item.name),
        seed.name,
      ).toEqual(seed.problems);
    }
  });

  it('as perguntas do Buraco estão no formulário Pavimentação, com risco', async () => {
    const [row] = await owner.db.select().from(forms).where(eq(forms.name, 'Pavimentação'));
    expect(
      row!.definition.fields.map((field) => [
        field.label,
        field.type === 'yes_no' && field.riskOnYes,
      ]),
    ).toEqual([
      ['O buraco está no meio da pista?', true],
      ['O buraco já causou algum acidente?', true],
    ]);
  });

  it('o mapa das categorias antigas aponta para o catálogo gravado', async () => {
    for (const target of Object.values(LEGACY_CATEGORY_MAP)) {
      const [activity] = await owner.db
        .select({ id: activities.id })
        .from(activities)
        .where(eq(activities.name, target.activity));
      expect(activity, target.activity).toBeDefined();
    }
  });
});

describe('RLS do catálogo', () => {
  it('todos leem; só o Admin da plataforma grava', async () => {
    for (const ctx of [adminCtx, supportCtx, tenantAdminCtx]) {
      const rows = await withContext(app.db, ctx, (tx) =>
        tx.select({ id: activities.id }).from(activities).limit(1),
      );
      expect(rows).toHaveLength(1);
    }
    const created = await withContext(app.db, adminCtx, async (tx) => {
      const [group] = await tx
        .insert(activityGroups)
        .values({ name: uniqueName('Grupo') })
        .returning();
      const [problem] = await tx
        .insert(problems)
        .values({ name: uniqueName('Problema') })
        .returning();
      const [activity] = await tx
        .insert(activities)
        .values({ name: uniqueName('Atividade RLS'), groupId: group!.id })
        .returning();
      await tx
        .insert(activityProblems)
        .values({ activityId: activity!.id, problemId: problem!.id, position: 0 });
      await tx.update(problems).set({ risk: true }).where(eq(problems.id, problem!.id));
      return { activity: activity!, problem: problem! };
    });

    for (const ctx of [supportCtx, tenantAdminCtx]) {
      expect(
        await dbError(
          withContext(app.db, ctx, (tx) => tx.insert(problems).values({ name: uniqueName('X') })),
        ),
      ).toMatch(/row-level security/);
      const updated = await withContext(app.db, ctx, (tx) =>
        tx
          .update(activities)
          .set({ name: uniqueName('Renomeada') })
          .where(eq(activities.id, created.activity.id))
          .returning(),
      );
      expect(updated).toHaveLength(0);
      const removed = await withContext(app.db, ctx, (tx) =>
        tx
          .delete(activityProblems)
          .where(eq(activityProblems.activityId, created.activity.id))
          .returning(),
      );
      expect(removed).toHaveLength(0);
    }
    // Ninguém apaga item do catálogo (excluir é desativar).
    expect(
      await dbError(
        withContext(app.db, adminCtx, (tx) =>
          tx.delete(problems).where(eq(problems.id, created.problem.id)),
        ),
      ),
    ).toMatch(/permission denied/);
  });

  it('o Formulário padrão é um só e não sai do ar', async () => {
    const [padrao] = await owner.db.select().from(forms).where(eq(forms.isDefault, true));
    expect(
      await dbError(
        withContext(app.db, adminCtx, (tx) =>
          tx.update(forms).set({ active: false }).where(eq(forms.id, padrao!.id)),
        ),
      ),
    ).toMatch(/forms_default_active_check/);
    expect(
      await dbError(
        withContext(app.db, adminCtx, (tx) =>
          tx.insert(forms).values({
            name: uniqueName('Outro padrão'),
            definition: padrao!.definition,
            isDefault: true,
          }),
        ),
      ),
    ).toMatch(/forms_one_default_idx/);
  });

  it('nomes únicos sem diferenciar maiúsculas, acentos e espaços', async () => {
    const name = uniqueName('Iluminação Teste');
    await owner.db.insert(problems).values({ name });
    expect(
      await dbError(
        owner.db.insert(problems).values({ name: `  ${name.toUpperCase().replace('Ç', 'C')} ` }),
      ),
    ).toMatch(/problems_name_key_key/);
  });
});

describe('liberação: cópia da atividade', () => {
  it('copia nome, ícone, cor e raio, e propaga a mudança para todas as prefeituras', async () => {
    const activity = await newActivity({ iconGroup: 'environment' });
    const a = await release(tenantA, departmentA, activity.id);
    const b = await release(tenantB, departmentB, activity.id);
    expect(a).toMatchObject({
      name: activity.name,
      icon: 'bug',
      iconGroup: 'environment',
      clusterRadiusM: 40,
      activityId: activity.id,
    });

    const renamed = uniqueName('Renomeada');
    await withContext(app.db, adminCtx, (tx) =>
      tx
        .update(activities)
        .set({ name: renamed, icon: 'rat', clusterRadiusM: 0 })
        .where(eq(activities.id, activity.id)),
    );
    for (const [tenantId, id] of [
      [tenantA, a.id],
      [tenantB, b.id],
    ] as const) {
      expect(await categoryOf(tenantId, id)).toMatchObject({
        name: renamed,
        icon: 'rat',
        clusterRadiusM: 0,
      });
    }
  });

  it('não libera a mesma atividade duas vezes na prefeitura', async () => {
    const activity = await newActivity();
    await release(tenantA, departmentA, activity.id);
    // O nome é cópia da atividade: vale a restrição da atividade ou a do nome, a que vier antes.
    expect(await dbError(release(tenantA, departmentA, activity.id))).toMatch(
      /categories_tenant_activity_key|categories_tenant_id_name_unique/,
    );
  });

  it('excluir a atividade tira a liberação de todas; restaurar não religa', async () => {
    const activity = await newActivity();
    const a = await release(tenantA, departmentA, activity.id);
    const b = await release(tenantB, departmentB, activity.id);
    await withContext(app.db, adminCtx, (tx) =>
      tx.update(activities).set({ active: false }).where(eq(activities.id, activity.id)),
    );
    expect((await categoryOf(tenantA, a.id)).active).toBe(false);
    expect((await categoryOf(tenantB, b.id)).active).toBe(false);

    // Religar com a atividade desativada é recusado.
    expect(
      await dbError(
        withContext(owner.db, { tenantId: tenantA }, (tx) =>
          tx.update(categories).set({ active: true }).where(eq(categories.id, a.id)),
        ),
      ),
    ).toMatch(/activity_inactive/);

    await withContext(app.db, adminCtx, (tx) =>
      tx.update(activities).set({ active: true }).where(eq(activities.id, activity.id)),
    );
    expect((await categoryOf(tenantA, a.id)).active).toBe(false);
    await withContext(owner.db, { tenantId: tenantA }, (tx) =>
      tx.update(categories).set({ active: true }).where(eq(categories.id, a.id)),
    );
    expect((await categoryOf(tenantA, a.id)).active).toBe(true);
  });

  it('a liberação exige atividade, e a cópia da atividade vale em qualquer UPDATE (0074)', async () => {
    const activity = await newActivity();
    expect(
      await dbError(
        owner.db.execute(
          sql`insert into categories (tenant_id, department_id, name)
              values (${tenantA}, ${departmentA}, ${uniqueName('Sem atividade')})`,
        ),
      ),
    ).toMatch(/activity_required/);

    const row = await withContext(owner.db, { tenantId: tenantA }, async (tx) => {
      const [inserted] = await tx
        .insert(categories)
        .values({
          tenantId: tenantA,
          departmentId: departmentA,
          activityId: activity.id,
          name: 'Nome qualquer',
          icon: 'trash-2',
          clusterRadiusM: 999,
        })
        .returning();
      return inserted!;
    });
    expect(row).toMatchObject({
      name: activity.name,
      icon: 'bug',
      clusterRadiusM: activity.clusterRadiusM,
    });

    // Mudar o nome, o ícone ou o raio direto na liberação não vale: volta a cópia da atividade.
    await withContext(owner.db, { tenantId: tenantA }, (tx) =>
      tx
        .update(categories)
        .set({ name: 'Outro nome', icon: 'trash-2', clusterRadiusM: 5, defaultDeadlineDays: 9 })
        .where(eq(categories.id, row.id)),
    );
    expect(await categoryOf(tenantA, row.id)).toMatchObject({
      name: activity.name,
      icon: 'bug',
      clusterRadiusM: activity.clusterRadiusM,
      defaultDeadlineDays: 9,
    });
  });

  it('conta as prefeituras com a atividade liberada só para a equipe', async () => {
    const activity = await newActivity();
    await release(tenantA, departmentA, activity.id);
    await release(tenantB, departmentB, activity.id);
    const count = (ctx: DbContext) =>
      withContext(app.db, ctx, async (tx) => {
        const result = await tx.execute<{ n: number }>(
          sql`select activity_tenant_count(${activity.id}) as n`,
        );
        return result.rows[0]!.n;
      });
    expect(await count(supportCtx)).toBe(2);
    expect(await count(tenantAdminCtx)).toBe(0);
  });
});

describe('solicitação: risco da cópia (has_risk)', () => {
  async function insertRequest(extra: Record<string, unknown>) {
    const activity = await newActivity();
    const category = await release(tenantA, departmentA, activity.id);
    return withContext(owner.db, { tenantId: tenantA }, async (tx) => {
      const point = geoPoint({ lat: -16.68, lng: -49.25 });
      const [occurrence] = await tx
        .insert(occurrences)
        .values({ tenantId: tenantA, categoryId: category.id, location: point })
        .returning();
      const [row] = await tx
        .insert(requests)
        .values({
          tenantId: tenantA,
          citizenId,
          categoryId: category.id,
          occurrenceId: occurrence!.id,
          description: '',
          location: point,
          gpsLocation: point,
          extra,
        })
        .returning();
      return row!;
    });
  }

  const formId = randomUUID();
  const yesNo = randomUUID();
  const select = randomUUID();
  const risky = randomUUID();
  const calm = randomUUID();
  const form = {
    id: formId,
    name: 'Formulário de teste',
    definition: {
      photos: { mode: 'required' as const, min: 1, max: 3 },
      description: { mode: 'optional' as const },
      location: { mode: 'required' as const },
      allowAnonymous: false,
      fields: [
        { id: yesNo, type: 'yes_no' as const, label: 'Risco?', required: false, riskOnYes: true },
        {
          id: select,
          type: 'select' as const,
          label: 'Situação',
          required: true,
          options: [
            { id: risky, label: 'Bloqueado', risk: true },
            { id: calm, label: 'Livre', risk: false },
          ],
        },
      ],
    },
  };
  const plainProblem = problemSnapshot({ id: randomUUID(), name: 'Comum', risk: false });

  it('fica sem risco quando nada marca risco', async () => {
    const row = await insertRequest({
      problem: plainProblem,
      form: formSnapshot(form, { [yesNo]: false, [select]: calm }),
    });
    expect(row.hasRisk).toBe(false);
  });

  it('marca o risco pelo problema, pela pergunta, pela opção e pelas respostas antigas', async () => {
    const byProblem = await insertRequest({
      problem: problemSnapshot({ id: randomUUID(), name: 'Grave', risk: true }),
    });
    const byQuestion = await insertRequest({
      problem: plainProblem,
      form: formSnapshot(form, { [yesNo]: true, [select]: calm }),
    });
    const byOption = await insertRequest({
      problem: plainProblem,
      form: formSnapshot(form, { [select]: risky }),
    });
    const legacy = await insertRequest({
      answers: [{ questionId: randomUUID(), text: 'No meio?', risk: true, answer: true }],
    });
    for (const row of [byProblem, byQuestion, byOption, legacy]) expect(row.hasRisk).toBe(true);
  });

  it('guarda o problema, o "Outro" e o anonimato', async () => {
    const [problem] = await owner.db.select().from(problems).limit(1);
    const row = await insertRequest({});
    const updated = await withContext(owner.db, { tenantId: tenantA }, async (tx) => {
      const [result] = await tx
        .update(requests)
        .set({ problemId: problem!.id, anonymous: true })
        .where(and(eq(requests.tenantId, tenantA), eq(requests.id, row.id)))
        .returning();
      return result!;
    });
    expect(updated).toMatchObject({ problemId: problem!.id, problemOther: false, anonymous: true });
  });
});
