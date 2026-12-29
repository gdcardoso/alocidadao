import { randomInt, randomUUID } from 'node:crypto';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, geoPoint, withContext, type Transaction } from './client.js';
import {
  departmentManagers,
  departments,
  fieldReports,
  memberships,
  occurrenceWorkflows,
  occurrences,
  panelNotifications,
  photos,
  requests,
  statusEvents,
  teams,
  tenants,
  users,
  workflowSteps,
  workflowVersions,
  workflows,
  workOrders,
} from './schema.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';
import { insertTestCategory } from './testing.js';

// Offline no app de campo (#22, migração 0062): hora do campo em status_events, registro de campo
// (RLS, GRANT por coluna, CHECKs), fotos do registro, aviso no sino e "desde quando no status".

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);
const POINT = { lat: -16.7, lng: -49.27 };

interface Town {
  tenantId: string;
  departmentId: string;
  otherDepartmentId: string;
  categoryId: string;
  teamId: string;
  admin: string;
  manager: string;
  otherManager: string;
  agent: string;
  citizen: string;
}

let town: Town;
let otherTown: Town;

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

async function user(label: string) {
  const [row] = await owner.db
    .insert(users)
    .values({ name: label, phone: `+55629${randomInt(10_000_000, 99_999_999)}` })
    .returning({ id: users.id });
  return row!.id;
}

async function seedTown(label: string): Promise<Town> {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({
      name: `Município Campo ${label}`,
      displayName: `Prefeitura Campo ${label}`,
      city: `Campo ${label}`,
      state: 'GO',
      ibgeCode: String(randomInt(5_200_000, 5_299_999)),
      status: 'active',
    })
    .returning();
  const tenantId = tenant!.id;
  const [admin, manager, otherManager, agent, citizen] = await Promise.all(
    ['admin', 'gestor', 'gestor-outro', 'agente', 'cidadao'].map((name) =>
      user(`${name} ${label}`),
    ),
  );
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [department] = await tx
      .insert(departments)
      .values({ tenantId, name: `Obras ${randomUUID().slice(0, 6)}` })
      .returning();
    const [other] = await tx
      .insert(departments)
      .values({ tenantId, name: `Limpeza ${randomUUID().slice(0, 6)}` })
      .returning();
    const category = await insertTestCategory(tx, {
      tenantId,
      departmentId: department!.id,
      name: 'Buraco',
    });
    const [team] = await tx
      .insert(teams)
      .values({ tenantId, departmentId: department!.id, name: 'Equipe Asfalto' })
      .returning();
    await tx.insert(memberships).values([
      { tenantId, userId: admin!, role: 'tenant_admin' },
      { tenantId, userId: manager!, role: 'manager' },
      { tenantId, userId: otherManager!, role: 'manager' },
      { tenantId, userId: agent!, role: 'field_agent' },
    ]);
    await tx.insert(departmentManagers).values([
      { tenantId, departmentId: department!.id, userId: manager! },
      { tenantId, departmentId: other!.id, userId: otherManager! },
    ]);
    return {
      tenantId,
      departmentId: department!.id,
      otherDepartmentId: other!.id,
      categoryId: category!.id,
      teamId: team!.id,
      admin: admin!,
      manager: manager!,
      otherManager: otherManager!,
      agent: agent!,
      citizen: citizen!,
    };
  });
}

/** Ocorrência com um relato (para o protocolo do aviso) e uma atividade no status pedido. */
async function seedWork(t: Town, status: 'cancelled' | 'in_execution' = 'cancelled') {
  return withContext(owner.db, { tenantId: t.tenantId }, async (tx) => {
    const [occurrence] = await tx
      .insert(occurrences)
      .values({
        tenantId: t.tenantId,
        categoryId: t.categoryId,
        location: geoPoint(POINT),
        status: 'in_progress',
      })
      .returning();
    const [request] = await tx
      .insert(requests)
      .values({
        tenantId: t.tenantId,
        citizenId: t.citizen,
        categoryId: t.categoryId,
        occurrenceId: occurrence!.id,
        status: 'in_progress',
        description: 'Buraco grande na rua',
        location: geoPoint(POINT),
        gpsLocation: geoPoint(POINT),
      })
      .returning();
    const [order] = await tx
      .insert(workOrders)
      .values({ tenantId: t.tenantId, occurrenceId: occurrence!.id, teamId: t.teamId, status })
      .returning();
    return { occurrenceId: occurrence!.id, protocol: request!.protocol, workOrderId: order!.id };
  });
}

function reportValues(t: Town, work: { occurrenceId: string; workOrderId: string }) {
  return {
    tenantId: t.tenantId,
    occurrenceId: work.occurrenceId,
    workOrderId: work.workOrderId,
    teamId: t.teamId,
    agentUserId: t.agent,
    action: 'complete' as const,
    note: 'Tapado com massa fria',
    occurredAt: new Date('2026-12-20T12:00:00Z'),
    workOrderStatus: 'cancelled' as const,
    connection: { sentOffline: true },
  };
}

/** Como a API: app_user no contexto do agente. */
const asAgent = <T>(t: Town, fn: (tx: Transaction) => Promise<T>) =>
  withContext(app.db, { tenantId: t.tenantId, userId: t.agent }, fn);
const asManager = <T>(t: Town, fn: (tx: Transaction) => Promise<T>) =>
  withContext(app.db, { tenantId: t.tenantId, userId: t.manager }, fn);

async function insertReport(t: Town, work: { occurrenceId: string; workOrderId: string }) {
  const [row] = await asAgent(t, (tx) =>
    tx.insert(fieldReports).values(reportValues(t, work)).returning(),
  );
  return row!;
}

beforeAll(async () => {
  town = await seedTown('A');
  otherTown = await seedTown('B');
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('registro de campo (field_reports)', () => {
  it('cada prefeitura só vê e grava os próprios registros', async () => {
    const work = await seedWork(town);
    const report = await insertReport(town, work);

    const seen = await asManager(otherTown, (tx) =>
      tx.select().from(fieldReports).where(eq(fieldReports.id, report.id)),
    );
    expect(seen).toEqual([]);

    const message = await dbError(
      asAgent(otherTown, (tx) => tx.insert(fieldReports).values(reportValues(town, work))),
    );
    expect(message).toMatch(/row-level security/);
  });

  it('o painel só dispensa: dismissed_at e dismissed_by juntos, nada mais muda', async () => {
    const work = await seedWork(town);
    const report = await insertReport(town, work);

    const editNote = await dbError(
      asManager(town, (tx) =>
        tx.update(fieldReports).set({ note: 'outra' }).where(eq(fieldReports.id, report.id)),
      ),
    );
    expect(editNote).toMatch(/permission denied/);

    const half = await dbError(
      asManager(town, (tx) =>
        tx
          .update(fieldReports)
          .set({ dismissedAt: new Date() })
          .where(eq(fieldReports.id, report.id)),
      ),
    );
    expect(half).toMatch(/field_reports_dismissed_check/);

    await asManager(town, (tx) =>
      tx
        .update(fieldReports)
        .set({ dismissedAt: new Date(), dismissedBy: town.manager })
        .where(eq(fieldReports.id, report.id)),
    );
    const [row] = await asManager(town, (tx) =>
      tx.select().from(fieldReports).where(eq(fieldReports.id, report.id)),
    );
    expect(row).toMatchObject({ dismissedBy: town.manager, note: 'Tapado com massa fria' });

    const remove = await dbError(
      asManager(town, (tx) => tx.delete(fieldReports).where(eq(fieldReports.id, report.id))),
    );
    expect(remove).toMatch(/permission denied/);
  });

  it('ação fora das três do agente é recusada', async () => {
    const work = await seedWork(town);
    const message = await dbError(
      asAgent(town, (tx) =>
        tx.insert(fieldReports).values({ ...reportValues(town, work), action: 'cancel' as never }),
      ),
    );
    expect(message).toMatch(/field_reports_action_check/);
  });

  it('avisa no sino o admin e o gestor da secretaria; não o agente nem outra secretaria', async () => {
    const work = await seedWork(town);
    const report = await insertReport(town, work);

    const bell = await owner.db
      .select({
        userId: panelNotifications.userId,
        kind: panelNotifications.kind,
        protocol: panelNotifications.protocol,
        workOrderId: panelNotifications.workOrderId,
        details: panelNotifications.details,
      })
      .from(panelNotifications)
      .where(
        and(
          eq(panelNotifications.occurrenceId, work.occurrenceId),
          eq(panelNotifications.kind, 'field_report_received'),
        ),
      )
      .orderBy(asc(panelNotifications.userId));

    expect(bell.map((row) => row.userId).toSorted()).toEqual([town.admin, town.manager].toSorted());
    for (const row of bell) {
      expect(row).toMatchObject({
        protocol: work.protocol,
        workOrderId: work.workOrderId,
        details: { fieldReportId: report.id, action: 'complete' },
      });
    }
    // O admin da outra prefeitura também não recebe.
    expect(bell.map((row) => row.userId)).not.toContain(otherTown.admin);
  });
});

/** Destinatários do aviso do registro de campo desta ocorrência. */
async function bellRecipients(occurrenceId: string) {
  const rows = await owner.db
    .select({ userId: panelNotifications.userId })
    .from(panelNotifications)
    .where(
      and(
        eq(panelNotifications.occurrenceId, occurrenceId),
        eq(panelNotifications.kind, 'field_report_received'),
      ),
    );
  return rows.map((row) => row.userId).toSorted();
}

describe('destino do aviso do registro de campo', () => {
  it('com workflow aberto, vai ao gestor do posto atual, não ao da categoria', async () => {
    const work = await seedWork(town);
    await withContext(owner.db, { tenantId: town.tenantId }, async (tx) => {
      const [wf] = await tx
        .insert(workflows)
        .values({ tenantId: town.tenantId, name: `Fluxo ${randomUUID().slice(0, 6)}` })
        .returning();
      const [version] = await tx
        .insert(workflowVersions)
        .values({ tenantId: town.tenantId, workflowId: wf!.id, versionNumber: 1 })
        .returning();
      const [step] = await tx
        .insert(workflowSteps)
        .values({
          tenantId: town.tenantId,
          versionId: version!.id,
          key: 'limpeza',
          name: 'Limpeza',
          stepType: 'review',
          departmentId: town.otherDepartmentId,
          publicStatus: 'in_progress',
          isInitial: true,
        })
        .returning();
      await tx.insert(occurrenceWorkflows).values({
        tenantId: town.tenantId,
        occurrenceId: work.occurrenceId,
        versionId: version!.id,
        currentStepId: step!.id,
        currentDepartmentId: town.otherDepartmentId,
      });
    });

    await insertReport(town, work);
    expect(await bellRecipients(work.occurrenceId)).toEqual(
      [town.admin, town.otherManager].toSorted(),
    );
  });

  it('gestor com vínculo inativo não recebe', async () => {
    const t = await seedTown('Inativo');
    await withContext(owner.db, { tenantId: t.tenantId }, (tx) =>
      tx
        .update(memberships)
        .set({ status: 'inactive' })
        .where(and(eq(memberships.userId, t.manager), eq(memberships.tenantId, t.tenantId))),
    );
    const work = await seedWork(t);
    await insertReport(t, work);
    expect(await bellRecipients(work.occurrenceId)).toEqual([t.admin]);
  });
});

describe('fotos do registro de campo', () => {
  it('não vinculam a registro de outra atividade', async () => {
    const work = await seedWork(town);
    const report = await insertReport(town, work);
    const other = await seedWork(town);
    const message = await dbError(
      asAgent(town, (tx) =>
        tx.insert(photos).values({
          tenantId: town.tenantId,
          workOrderId: other.workOrderId,
          fieldReportId: report.id,
          storageKey: `${town.tenantId}/${randomUUID()}.jpg`,
          uploadedBy: town.agent,
          review: 'pending',
          purpose: 'completion',
        }),
      ),
    );
    expect(message).toMatch(/photos_field_report_fk/);
  });

  it('vinculam ao registro, seguem únicas pela chave e exigem a atividade', async () => {
    const work = await seedWork(town);
    const report = await insertReport(town, work);
    const key = `${town.tenantId}/${randomUUID()}.jpg`;

    await asAgent(town, (tx) =>
      tx.insert(photos).values({
        tenantId: town.tenantId,
        workOrderId: work.workOrderId,
        fieldReportId: report.id,
        storageKey: key,
        uploadedBy: town.agent,
        review: 'pending',
        purpose: 'completion',
      }),
    );

    const reused = await dbError(
      asAgent(town, (tx) =>
        tx.insert(photos).values({
          tenantId: town.tenantId,
          workOrderId: work.workOrderId,
          storageKey: key,
          uploadedBy: town.agent,
          review: 'pending',
          purpose: 'completion',
        }),
      ),
    );
    expect(reused).toMatch(/photos_storage_key_unique/);

    // Foto do relato (sem atividade) não pode apontar para registro de campo.
    const [request] = await owner.db
      .select({ id: requests.id })
      .from(requests)
      .where(eq(requests.occurrenceId, work.occurrenceId));
    const wrongOwner = await dbError(
      asAgent(town, (tx) =>
        tx.insert(photos).values({
          tenantId: town.tenantId,
          requestId: request!.id,
          fieldReportId: report.id,
          storageKey: `${town.tenantId}/${randomUUID()}.jpg`,
          uploadedBy: town.agent,
          purpose: 'report',
        }),
      ),
    );
    expect(wrongOwner).toMatch(/photos_field_report_check/);
  });
});

describe('hora do campo nos eventos', () => {
  it('app_user grava occurred_at, e "desde quando no status" usa a hora do campo', async () => {
    const work = await seedWork(town, 'in_execution');
    const arrived = new Date();
    const field = new Date(arrived.getTime() - 9 * 3600_000);

    await asAgent(town, (tx) =>
      tx.insert(statusEvents).values({
        tenantId: town.tenantId,
        occurrenceId: work.occurrenceId,
        workOrderId: work.workOrderId,
        fromStatus: 'assigned',
        toStatus: 'in_execution',
        actorUserId: town.agent,
        occurredAt: field,
      }),
    );

    const since = async () => {
      const result = await withContext(owner.db, { tenantId: town.tenantId }, (tx) =>
        tx.execute<{ since: string }>(sql`
          SELECT platform_work_order_status_since(w)::text AS since
          FROM work_orders w WHERE w.id = ${work.workOrderId}
        `),
      );
      return new Date(result.rows[0]!.since).getTime();
    };
    expect(await since()).toBe(field.getTime());

    // Evento sem hora do campo (painel, workflow): vale a chegada.
    await withContext(owner.db, { tenantId: town.tenantId }, (tx) =>
      tx.insert(statusEvents).values({
        tenantId: town.tenantId,
        occurrenceId: work.occurrenceId,
        workOrderId: work.workOrderId,
        fromStatus: 'in_execution',
        toStatus: 'in_execution',
        actorUserId: town.manager,
      }),
    );
    expect(await since()).toBeGreaterThanOrEqual(arrived.getTime() - 1000);
  });
});
