import { randomInt, randomUUID } from 'node:crypto';
import type { TeamEventActorRole } from '@alocidadao/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, withContext, type DbContext, type Transaction } from './client.js';
import { departments, memberships, teamEvents, teams, tenants, users } from './schema.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';

// Equipe desativável e trilha da equipe (#23, migração 0060): RLS e GRANT de team_events, CHECKs,
// gatilho de vínculo na reativação e na troca, nome ocupado pela equipe desativada.

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);

let tenantA: string;
let tenantB: string;
let ctxA: DbContext;
let ctxB: DbContext;
let actorId: string;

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
      name: `Município Equipes ${label}`,
      displayName: `Prefeitura Equipes ${label}`,
      city: `Equipes ${label}`,
      state: 'GO',
      ibgeCode: String(randomInt(5_300_000, 5_399_999)),
      status: 'active',
    })
    .returning();
  return tenant!.id;
}

const inA = <T>(fn: (tx: Transaction) => Promise<T>) => withContext(app.db, ctxA, fn);

async function department(tenantId: string) {
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [row] = await tx
      .insert(departments)
      .values({ tenantId, name: uniqueName('Secretaria') })
      .returning({ id: departments.id });
    return row!.id;
  });
}

async function team(departmentId: string) {
  const [row] = await inA((tx) =>
    tx
      .insert(teams)
      .values({ tenantId: tenantA, departmentId, name: uniqueName('Equipe') })
      .returning({ id: teams.id }),
  );
  return row!.id;
}

// Ligar e desligar secretaria é do Admin da plataforma; aqui direto com o dono do banco.
const setDepartmentActive = (id: string, active: boolean) =>
  withContext(owner.db, { tenantId: tenantA }, (tx) =>
    tx.update(departments).set({ active }).where(eq(departments.id, id)),
  );

const deactivate = (id: string) =>
  inA((tx) =>
    tx.update(teams).set({ active: false, deactivatedAt: new Date() }).where(eq(teams.id, id)),
  );

beforeAll(async () => {
  tenantA = await createTenant('A');
  tenantB = await createTenant('B');
  const [user] = await owner.db
    .insert(users)
    .values({ name: 'Admin Equipes', phone: `+55119${randomInt(10_000_000, 99_999_999)}` })
    .returning();
  actorId = user!.id;
  await withContext(owner.db, { tenantId: tenantA }, (tx) =>
    tx.insert(memberships).values({ tenantId: tenantA, userId: actorId, role: 'tenant_admin' }),
  );
  ctxA = { tenantId: tenantA, userId: actorId };
  ctxB = { tenantId: tenantB, userId: actorId };
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('teams.active (0060)', () => {
  it('nasce ativa e exige deactivated_at coerente com a situação', async () => {
    const teamId = await team(await department(tenantA));
    const [row] = await inA((tx) =>
      tx
        .select({ active: teams.active, deactivatedAt: teams.deactivatedAt })
        .from(teams)
        .where(eq(teams.id, teamId)),
    );
    expect(row).toEqual({ active: true, deactivatedAt: null });

    expect(
      await dbError(
        inA((tx) => tx.update(teams).set({ active: false }).where(eq(teams.id, teamId))),
      ),
    ).toMatch(/teams_deactivated_at_check/);
    expect(
      await dbError(
        inA((tx) =>
          tx.update(teams).set({ deactivatedAt: new Date() }).where(eq(teams.id, teamId)),
        ),
      ),
    ).toMatch(/teams_deactivated_at_check/);
  });

  it('reativar numa secretaria desligada conta como vínculo novo; numa ligada passa', async () => {
    const deptId = await department(tenantA);
    const teamId = await team(deptId);
    await deactivate(teamId);
    // Desativar e editar sem reativar continuam passando com a secretaria desligada.
    await setDepartmentActive(deptId, false);
    await inA((tx) =>
      tx
        .update(teams)
        .set({ name: uniqueName('Renomeada') })
        .where(eq(teams.id, teamId)),
    );

    const reactivate = () =>
      inA((tx) =>
        tx.update(teams).set({ active: true, deactivatedAt: null }).where(eq(teams.id, teamId)),
      );
    expect(await dbError(reactivate())).toMatch(/department_inactive/);

    // Reativar já trocando para uma secretaria ligada passa (um único UPDATE).
    const other = await department(tenantA);
    await inA((tx) =>
      tx
        .update(teams)
        .set({ active: true, deactivatedAt: null, departmentId: other })
        .where(eq(teams.id, teamId)),
    );

    await deactivate(teamId);
    await reactivate();
  });

  it('mover para secretaria desligada é recusado; para ligada passa', async () => {
    const from = await department(tenantA);
    const off = await department(tenantA);
    const on = await department(tenantA);
    const teamId = await team(from);
    await setDepartmentActive(off, false);

    expect(
      await dbError(
        inA((tx) => tx.update(teams).set({ departmentId: off }).where(eq(teams.id, teamId))),
      ),
    ).toMatch(/department_inactive/);
    await inA((tx) => tx.update(teams).set({ departmentId: on }).where(eq(teams.id, teamId)));
  });

  it('a equipe desativada continua ocupando o nome', async () => {
    const deptId = await department(tenantA);
    const name = uniqueName('Asfalto');
    const [first] = await inA((tx) =>
      tx.insert(teams).values({ tenantId: tenantA, departmentId: deptId, name }).returning(),
    );
    await deactivate(first!.id);
    expect(
      await dbError(
        inA((tx) =>
          tx
            .insert(teams)
            .values({ tenantId: tenantA, departmentId: deptId, name: name.toUpperCase() }),
        ),
      ),
    ).toMatch(/teams_tenant_name_idx/);
  });
});

describe('team_events (0060)', () => {
  it('grava a troca e isola por prefeitura', async () => {
    const from = await department(tenantA);
    const to = await department(tenantA);
    const teamId = await team(from);
    await inA((tx) =>
      tx.insert(teamEvents).values({
        tenantId: tenantA,
        teamId,
        kind: 'moved',
        fromDepartmentId: from,
        toDepartmentId: to,
        actorUserId: actorId,
        actorRole: 'tenant_admin',
      }),
    );

    const seenByA = await inA((tx) =>
      tx.select().from(teamEvents).where(eq(teamEvents.teamId, teamId)),
    );
    expect(seenByA).toHaveLength(1);
    expect(seenByA[0]).toMatchObject({ kind: 'moved', fromDepartmentId: from, toDepartmentId: to });

    const seenByB = await withContext(app.db, ctxB, (tx) =>
      tx.select().from(teamEvents).where(eq(teamEvents.teamId, teamId)),
    );
    expect(seenByB).toHaveLength(0);

    // Gravar evento de outra prefeitura é recusado pela política.
    expect(
      await dbError(
        withContext(app.db, ctxB, (tx) =>
          tx.insert(teamEvents).values({
            tenantId: tenantA,
            teamId,
            kind: 'deactivated',
            actorUserId: actorId,
            actorRole: 'tenant_admin',
          }),
        ),
      ),
    ).toMatch(/row-level security/);
  });

  it('é trilha: app_user não altera nem apaga', async () => {
    const teamId = await team(await department(tenantA));
    const [event] = await inA((tx) =>
      tx
        .insert(teamEvents)
        .values({
          tenantId: tenantA,
          teamId,
          kind: 'deactivated',
          actorUserId: actorId,
          actorRole: 'manager',
        })
        .returning({ id: teamEvents.id }),
    );

    expect(
      await dbError(
        inA((tx) =>
          tx.update(teamEvents).set({ actorRole: 'staff' }).where(eq(teamEvents.id, event!.id)),
        ),
      ),
    ).toMatch(/permission denied/);
    expect(
      await dbError(inA((tx) => tx.delete(teamEvents).where(eq(teamEvents.id, event!.id)))),
    ).toMatch(/permission denied/);
  });

  it('confere papel e secretarias por tipo de evento', async () => {
    const from = await department(tenantA);
    const to = await department(tenantA);
    const teamId = await team(from);
    const base = { tenantId: tenantA, teamId, actorUserId: actorId, actorRole: 'staff' as const };

    const refusals = await Promise.all([
      // Papel fora da lista.
      dbError(
        inA((tx) =>
          tx.insert(teamEvents).values({
            ...base,
            kind: 'deactivated',
            // Fora do tipo de propósito: quem recusa aqui é o CHECK do banco.
            actorRole: 'agent' as TeamEventActorRole,
          }),
        ),
      ),
      // Troca sem destino, ou para a mesma secretaria.
      dbError(
        inA((tx) =>
          tx.insert(teamEvents).values({ ...base, kind: 'moved', fromDepartmentId: from }),
        ),
      ),
      dbError(
        inA((tx) =>
          tx
            .insert(teamEvents)
            .values({ ...base, kind: 'moved', fromDepartmentId: from, toDepartmentId: from }),
        ),
      ),
      // Desativar não leva secretaria.
      dbError(
        inA((tx) =>
          tx.insert(teamEvents).values({ ...base, kind: 'deactivated', toDepartmentId: to }),
        ),
      ),
      // Reativar com troca leva as duas; com uma só, não.
      dbError(
        inA((tx) =>
          tx.insert(teamEvents).values({ ...base, kind: 'reactivated', toDepartmentId: to }),
        ),
      ),
    ]);
    expect(refusals[0]).toMatch(/team_events_actor_role_check/);
    for (const message of refusals.slice(1))
      expect(message).toMatch(/team_events_departments_check/);

    await inA((tx) =>
      tx.insert(teamEvents).values([
        { ...base, kind: 'reactivated' },
        { ...base, kind: 'reactivated', fromDepartmentId: from, toDepartmentId: to },
      ]),
    );
  });
});
