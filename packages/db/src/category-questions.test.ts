import { randomInt, randomUUID } from 'node:crypto';
import {
  BURACO_TEMPLATE_DEFINITION,
  BURACO_TEMPLATE_NAME,
  workflowTemplateDefinitionSchema,
  type AnswerSnapshot,
  type CategoryQuestion,
} from '@alocidadao/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, geoPoint, withContext, type DbContext } from './client.js';
import {
  categories,
  departments,
  memberships,
  occurrenceStepEvents,
  occurrenceWorkflows,
  occurrences,
  photos,
  requests,
  teams,
  tenants,
  users,
  workflowSteps,
  workflowTemplates,
  workflowTemplateVersions,
  workflowVersions,
  workOrders,
} from './schema.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';

// Buraco na via (#11, migração 0061): perguntas da categoria, risco da solicitação, foto de
// transição, foto de encerramento para a notificação e modelo de catálogo.

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);
const POINT = { lat: -17.68, lng: -49.28 };

let tenantId: string;
let departmentId: string;
let categoryId: string;
let citizenId: string;
let teamId: string;
let adminCtx: DbContext;
let supportCtx: DbContext;
let tenantAdminCtx: DbContext;

/** Mensagem original do Postgres (o Drizzle embrulha o erro). */
async function dbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    let current: unknown = error;
    while (current instanceof Error && current.cause) current = current.cause;
    return (current as Error).message;
  }
  throw new Error('Era esperado que o banco recusasse a operação');
}

async function phoneUser(name: string, platformRole?: 'admin' | 'support') {
  const [user] = await owner.db
    .insert(users)
    .values({ name, phone: `+55629${randomInt(10_000_000, 99_999_999)}`, platformRole })
    .returning();
  return user!.id;
}

function question(text: string, risk: boolean): CategoryQuestion {
  return { id: randomUUID(), text, risk };
}

async function newOccurrence() {
  const [row] = await owner.db
    .insert(occurrences)
    .values({ tenantId, categoryId, location: geoPoint(POINT) })
    .returning();
  return row!.id;
}

async function newRequest(occurrenceId: string, answers?: AnswerSnapshot[] | null) {
  const [row] = await withContext(owner.db, { tenantId }, (tx) =>
    tx
      .insert(requests)
      .values({
        tenantId,
        citizenId,
        categoryId,
        occurrenceId,
        description: 'Buraco grande na pista',
        location: geoPoint(POINT),
        gpsLocation: geoPoint(POINT),
        extra: answers === undefined ? {} : { answers },
      })
      .returning(),
  );
  return row!;
}

function answer(risk: boolean, value: boolean): AnswerSnapshot {
  return { questionId: randomUUID(), text: `Pergunta ${randomUUID()}`, risk, answer: value };
}

/** Evento de etapa real: instância do fluxo padrão da prefeitura na Triagem. */
async function newStepEvent(occurrenceId: string) {
  const [version] = await owner.db
    .select({ id: workflowVersions.id })
    .from(workflowVersions)
    .where(and(eq(workflowVersions.tenantId, tenantId), eq(workflowVersions.status, 'published')))
    .limit(1);
  const [step] = await owner.db
    .select({ id: workflowSteps.id })
    .from(workflowSteps)
    .where(and(eq(workflowSteps.versionId, version!.id), eq(workflowSteps.key, 'triagem')));
  const [instance] = await owner.db
    .insert(occurrenceWorkflows)
    .values({ tenantId, occurrenceId, versionId: version!.id, currentStepId: step!.id })
    .returning();
  const [event] = await owner.db
    .insert(occurrenceStepEvents)
    .values({
      tenantId,
      instanceId: instance!.id,
      occurrenceId,
      toStepId: step!.id,
      eventKind: 'transition',
    })
    .returning();
  return event!.id;
}

beforeAll(async () => {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({
      name: 'Município Buraco',
      displayName: 'Prefeitura Buraco',
      city: `Buraco ${randomUUID().slice(0, 6)}`,
      state: 'GO',
      ibgeCode: String(randomInt(5_200_000, 5_299_999)),
      status: 'active',
    })
    .returning();
  tenantId = tenant!.id;
  const [department] = await withContext(owner.db, { tenantId }, (tx) =>
    tx
      .insert(departments)
      .values({ tenantId, name: `Obras ${randomUUID()}` })
      .returning(),
  );
  departmentId = department!.id;
  const [category] = await owner.db
    .insert(categories)
    .values({ tenantId, departmentId, name: 'Buraco na via' })
    .returning();
  categoryId = category!.id;
  const [team] = await owner.db
    .insert(teams)
    .values({ tenantId, departmentId, name: `Tapa-buraco ${randomUUID()}` })
    .returning();
  teamId = team!.id;
  citizenId = await phoneUser('Cidadão Buraco');
  const adminId = await phoneUser('Admin Buraco', 'admin');
  const supportId = await phoneUser('Suporte Buraco', 'support');
  const tenantAdminId = await phoneUser('Admin Prefeitura Buraco');
  await owner.db
    .insert(memberships)
    .values({ tenantId, userId: tenantAdminId, role: 'tenant_admin' });
  adminCtx = { tenantId, userId: adminId, platformRole: 'admin' };
  supportCtx = { tenantId, userId: supportId, platformRole: 'support' };
  tenantAdminCtx = { tenantId, userId: tenantAdminId };
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('perguntas da categoria (extra_fields)', () => {
  it('o Admin da plataforma grava as perguntas', async () => {
    const questions = [question('Está no meio da pista?', true)];
    await withContext(app.db, adminCtx, (tx) =>
      tx.update(categories).set({ extraFields: questions }).where(eq(categories.id, categoryId)),
    );
    const [row] = await owner.db
      .select({ extraFields: categories.extraFields })
      .from(categories)
      .where(eq(categories.id, categoryId));
    expect(row!.extraFields).toEqual(questions);
  });

  it('suporte e prefeitura não alteram as perguntas, mas editam o resto da categoria', async () => {
    for (const ctx of [supportCtx, tenantAdminCtx]) {
      const message = await dbError(
        withContext(app.db, ctx, (tx) =>
          tx
            .update(categories)
            .set({ extraFields: [question('Negada?', false)] })
            .where(eq(categories.id, categoryId)),
        ),
      );
      expect(message).toContain('questions_admin_only');
    }
    const renamed = await withContext(app.db, tenantAdminCtx, (tx) =>
      tx
        .update(categories)
        .set({ defaultDeadlineDays: 5 })
        .where(eq(categories.id, categoryId))
        .returning(),
    );
    expect(renamed).toHaveLength(1);
  });

  it('a prefeitura cria categoria sem perguntas, nunca com perguntas', async () => {
    const created = await withContext(app.db, tenantAdminCtx, (tx) =>
      tx.insert(categories).values({ tenantId, departmentId, name: 'Calçada' }).returning(),
    );
    expect(created[0]!.extraFields).toEqual([]);
    const message = await dbError(
      withContext(app.db, tenantAdminCtx, (tx) =>
        tx.insert(categories).values({
          tenantId,
          departmentId,
          name: 'Esgoto',
          extraFields: [question('Cheiro?', false)],
        }),
      ),
    );
    expect(message).toContain('questions_admin_only');
  });

  it('o banco recusa mais de 5 perguntas e o que não for lista', async () => {
    const six = Array.from({ length: 6 }, (_, i) => question(`Pergunta ${i}?`, false));
    expect(
      await dbError(
        owner.db.update(categories).set({ extraFields: six }).where(eq(categories.id, categoryId)),
      ),
    ).toContain('categories_extra_fields_check');
    expect(
      await dbError(
        owner.db.execute(
          sql`update categories set extra_fields = '{}'::jsonb where id = ${categoryId}`,
        ),
      ),
    ).toContain('categories_extra_fields_check');
  });
});

describe('risco da solicitação (has_risk)', () => {
  it('indica risco só com "Sim" numa pergunta de risco', async () => {
    const occurrenceId = await newOccurrence();
    const cases: [AnswerSnapshot[] | null | undefined, boolean][] = [
      [undefined, false],
      [null, false],
      [[], false],
      [[answer(true, false), answer(false, true)], false],
      [[answer(false, true), answer(true, true)], true],
    ];
    for (const [answers, expected] of cases) {
      const row = await newRequest(occurrenceId, answers);
      expect(row.hasRisk, JSON.stringify(answers)).toBe(expected);
    }
  });
});

describe('foto de transição (photos.step_event_id)', () => {
  it('grava a foto ligada ao evento de etapa', async () => {
    const occurrenceId = await newOccurrence();
    const stepEventId = await newStepEvent(occurrenceId);
    const [row] = await owner.db
      .insert(photos)
      .values({
        tenantId,
        stepEventId,
        storageKey: `tenants/${tenantId}/transitions/${randomUUID()}.jpg`,
        uploadedBy: citizenId,
        purpose: 'transition',
      })
      .returning();
    expect(row!.stepEventId).toBe(stepEventId);
  });

  it('recusa foto de transição sem evento, evento com outro propósito e dois donos', async () => {
    const occurrenceId = await newOccurrence();
    const request = await newRequest(occurrenceId);
    const stepEventId = await newStepEvent(occurrenceId);
    const [order] = await owner.db
      .insert(workOrders)
      .values({ tenantId, occurrenceId, teamId, status: 'assigned' })
      .returning();
    const base = { tenantId, uploadedBy: citizenId };
    expect(
      await dbError(
        owner.db.insert(photos).values({
          ...base,
          workOrderId: order!.id,
          review: 'pending',
          storageKey: `t/${randomUUID()}.jpg`,
          purpose: 'transition',
        }),
      ),
    ).toContain('photos_transition_check');
    expect(
      await dbError(
        owner.db.insert(photos).values({
          ...base,
          stepEventId,
          storageKey: `t/${randomUUID()}.jpg`,
          purpose: 'completion',
        }),
      ),
    ).toContain('photos_transition_check');
    expect(
      await dbError(
        owner.db.insert(photos).values({
          ...base,
          requestId: request.id,
          stepEventId,
          storageKey: `t/${randomUUID()}.jpg`,
          purpose: 'transition',
        }),
      ),
    ).toContain('photos_owner_check');
  });
});

describe('foto de encerramento para a notificação', () => {
  async function completedOrder(occurrenceId: string, published: boolean) {
    const [order] = await owner.db
      .insert(workOrders)
      .values({
        tenantId,
        occurrenceId,
        teamId,
        status: 'completed',
        completedAt: new Date(),
        publishedAt: published ? new Date() : null,
      })
      .returning();
    return order!.id;
  }

  async function photo(workOrderId: string, review: 'pending' | 'published' | 'discarded') {
    const storageKey = `tenants/${tenantId}/completion/${randomUUID()}.jpg`;
    await owner.db.insert(photos).values({
      tenantId,
      workOrderId,
      storageKey,
      uploadedBy: citizenId,
      review,
      purpose: 'completion',
    });
    return storageKey;
  }

  async function completionPhoto(requestId: string) {
    const result = await app.db.execute<{ key: string | null }>(
      sql`select notification_completion_photo(${requestId}) as key`,
    );
    return result.rows[0]!.key;
  }

  it('devolve a primeira foto publicada, mesmo sem contexto de prefeitura', async () => {
    const occurrenceId = await newOccurrence();
    const request = await newRequest(occurrenceId);
    const order = await completedOrder(occurrenceId, true);
    await photo(order, 'discarded');
    const first = await photo(order, 'published');
    await photo(order, 'published');
    expect(await completionPhoto(request.id)).toBe(first);
  });

  it('sem publicação ou sem foto publicada, devolve nulo', async () => {
    const unpublishedOccurrence = await newOccurrence();
    const unpublished = await newRequest(unpublishedOccurrence);
    const draft = await completedOrder(unpublishedOccurrence, false);
    await photo(draft, 'published');
    expect(await completionPhoto(unpublished.id)).toBeNull();

    const pendingOccurrence = await newOccurrence();
    const pending = await newRequest(pendingOccurrence);
    await photo(await completedOrder(pendingOccurrence, true), 'pending');
    expect(await completionPhoto(pending.id)).toBeNull();
  });
});

describe('modelo de catálogo "Buraco na via"', () => {
  it('existe publicado, com o conteúdo de BURACO_TEMPLATE_DEFINITION', async () => {
    const rows = await owner.db
      .select({
        suggestedCategory: workflowTemplates.suggestedCategory,
        versionNumber: workflowTemplateVersions.versionNumber,
        definition: workflowTemplateVersions.definition,
        publishedBy: workflowTemplateVersions.publishedBy,
      })
      .from(workflowTemplates)
      .innerJoin(
        workflowTemplateVersions,
        eq(workflowTemplateVersions.templateId, workflowTemplates.id),
      )
      .where(eq(workflowTemplates.name, BURACO_TEMPLATE_NAME))
      .orderBy(asc(workflowTemplateVersions.versionNumber));
    // Versão 1 da 0061; a 0064 publica a 2, com a pendência da concessionária (#14).
    expect(rows.map((row) => row.versionNumber)).toEqual([1, 2]);
    expect(rows[0]!.suggestedCategory).toBe('Pavimentação e Vias');
    expect(rows.every((row) => row.publishedBy === null)).toBe(true);
    const latest = workflowTemplateDefinitionSchema.parse(rows[1]!.definition);
    expect(latest).toEqual(workflowTemplateDefinitionSchema.parse(BURACO_TEMPLATE_DEFINITION));
    // A 1 é a mesma sem a etapa e as transições da pendência.
    const first = workflowTemplateDefinitionSchema.parse(rows[0]!.definition);
    expect(first).toEqual({
      steps: latest.steps.filter((step) => step.key !== 'pendente_concessionaria'),
      transitions: latest.transitions.filter(
        (t) =>
          t.fromStepKey !== 'pendente_concessionaria' && t.toStepKey !== 'pendente_concessionaria',
      ),
    });
  });
});
