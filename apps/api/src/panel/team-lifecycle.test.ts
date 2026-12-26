import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  ACTIVE_WORK_ORDER_STATUSES,
  teamActiveWorkResponseSchema,
  teamErrorBodySchema,
  teamEventsResponseSchema,
  teamSummarySchema,
  type GeoPoint,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import { and, asc, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

// Mover equipe para outra secretaria, desativar, reativar e histórico (#23, task 3.0).

const { departments, staffAuditEvents, teamEvents, teams, workOrders } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

const CENTER: GeoPoint = { lat: -23.2, lng: -47.2 };

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

async function call(
  method: 'GET' | 'PATCH' | 'POST',
  url: string,
  userId: string,
  tenantId: string,
  payload?: Record<string, unknown>,
) {
  return app.inject({
    method,
    url,
    headers: await panelAuthHeader(appDb.db, userId, tenantId),
    ...(payload ? { payload } : {}),
  });
}

/** Prefeitura com Obras, Iluminação e Infraestrutura, a equipe em Obras e quem age. */
async function seed() {
  const base = await fx.seedPanelTenant();
  const infraId = await withContext(owner.db, { tenantId: base.tenantId }, async (tx) => {
    const [row] = await tx
      .insert(departments)
      .values({ tenantId: base.tenantId, name: 'Infraestrutura' })
      .returning({ id: departments.id });
    return row!.id;
  });
  const teamId = await fx.addTeam(base.tenantId, { departmentId: base.worksId, name: 'Asfalto' });
  return {
    ...base,
    infraId,
    teamId,
    adminId: await fx.newAdmin(base.tenantId),
    bothManagerId: await fx.newManager(base.tenantId, [base.worksId, infraId], 'Gestor Dois'),
    worksManagerId: await fx.newManager(base.tenantId, [base.worksId], 'Gestor Obras'),
    infraManagerId: await fx.newManager(base.tenantId, [infraId], 'Gestor Infra'),
  };
}
type Seed = Awaited<ReturnType<typeof seed>>;

const moveBody = (departmentId: string) => ({
  name: 'Asfalto',
  baseAddress: null,
  baseLocation: null,
  departmentId,
});

async function activeWorkOrder(s: Seed, status: WorkOrderStatus, address = 'Rua A, 10') {
  const occurrenceId = await fx.addOccurrence(s.tenantId, {
    categoryId: s.potholeId,
    at: CENTER,
  });
  const request = await fx.addRequest(s.tenantId, {
    occurrenceId,
    categoryId: s.potholeId,
    citizenId: s.citizenId,
    at: CENTER,
    address,
  });
  await fx.addWorkOrder(s.tenantId, { occurrenceId, teamId: s.teamId, status });
  return { occurrenceId, protocol: request.protocol };
}

const teamRow = (s: Seed) =>
  withContext(owner.db, { tenantId: s.tenantId }, async (tx) => {
    const [row] = await tx.select().from(teams).where(eq(teams.id, s.teamId));
    return row!;
  });

const events = (s: Seed) =>
  withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
    tx
      .select()
      .from(teamEvents)
      .where(eq(teamEvents.teamId, s.teamId))
      .orderBy(asc(teamEvents.createdAt)),
  );

describe('mover equipe para outra secretaria (#23)', () => {
  it('admin move; agentes vão junto; grava o evento com origem e destino', async () => {
    const s = await seed();
    const agentId = await fx.addAgent(s.tenantId, s.teamId, 'active');

    const res = await call('PATCH', `/panel/teams/${s.teamId}`, s.adminId, s.tenantId, {
      ...moveBody(s.infraId),
      name: 'Asfalto Novo',
    });
    expect(res.statusCode).toBe(200);
    const team = teamSummarySchema.parse(res.json());
    expect(team).toMatchObject({
      name: 'Asfalto Novo',
      departmentId: s.infraId,
      departmentName: 'Infraestrutura',
      agentCount: 1,
      active: true,
    });
    expect(await events(s)).toEqual([
      expect.objectContaining({
        kind: 'moved',
        fromDepartmentId: s.worksId,
        toDepartmentId: s.infraId,
        actorUserId: s.adminId,
        actorRole: 'tenant_admin',
      }),
    ]);

    // O agente continua na equipe, agora vista pelo gestor da Infraestrutura.
    const agents = await call(
      'GET',
      `/panel/teams/${s.teamId}/agents`,
      s.infraManagerId,
      s.tenantId,
    );
    expect(agents.statusCode).toBe(200);
    expect(agents.json().items.map((a: { userId: string }) => a.userId)).toEqual([agentId]);
    // E o gestor só de Obras deixa de ver.
    const gone = await call('GET', `/panel/teams/${s.teamId}/agents`, s.worksManagerId, s.tenantId);
    expect(gone.statusCode).toBe(404);
  });

  it('gestor das duas move; só da origem recebe 422; só do destino, 404', async () => {
    const s = await seed();
    const onlyOrigin = await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.worksManagerId,
      s.tenantId,
      moveBody(s.infraId),
    );
    expect(onlyOrigin.statusCode).toBe(422);
    expect(onlyOrigin.json()).toEqual({ code: 'department_not_eligible' });

    const onlyTarget = await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.infraManagerId,
      s.tenantId,
      moveBody(s.infraId),
    );
    expect(onlyTarget.statusCode).toBe(404);
    expect(onlyTarget.json()).toEqual({ code: 'team_not_found' });
    expect((await teamRow(s)).departmentId).toBe(s.worksId);

    const both = await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.bothManagerId,
      s.tenantId,
      moveBody(s.infraId),
    );
    expect(both.statusCode).toBe(200);
    expect((await events(s))[0]).toMatchObject({ kind: 'moved', actorRole: 'manager' });
  });

  it('destino desligado ou de outra prefeitura é 422; sem troca não grava evento', async () => {
    const s = await seed();
    const other = await fx.seedPanelTenant();
    await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, s.infraId)),
    );

    for (const departmentId of [s.infraId, other.worksId]) {
      const res = await call(
        'PATCH',
        `/panel/teams/${s.teamId}`,
        s.adminId,
        s.tenantId,
        moveBody(departmentId),
      );
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ code: 'department_not_eligible' });
    }

    // Mesma secretaria: edição comum.
    const same = await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.adminId,
      s.tenantId,
      moveBody(s.worksId),
    );
    expect(same.statusCode).toBe(200);
    expect(await events(s)).toEqual([]);
  });

  it('com atividade em andamento a troca é recusada com a lista; concluída ou cancelada, não', async () => {
    const s = await seed();
    const created = [];
    for (const status of ACTIVE_WORK_ORDER_STATUSES) {
      created.push(await activeWorkOrder(s, status, `Rua ${status}`));
    }

    const res = await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.adminId,
      s.tenantId,
      moveBody(s.infraId),
    );
    expect(res.statusCode).toBe(409);
    const body = teamErrorBodySchema.parse(res.json());
    expect(body.code).toBe('team_has_active_work_orders');
    expect(body.count).toBe(ACTIVE_WORK_ORDER_STATUSES.length);
    expect(body.items).toHaveLength(ACTIVE_WORK_ORDER_STATUSES.length);
    expect(body.items![0]).toEqual({
      occurrenceId: created[0]!.occurrenceId,
      protocol: created[0]!.protocol,
      title: `Buraco · Rua ${ACTIVE_WORK_ORDER_STATUSES[0]}`,
      // A situação vai junto: a recusa diz o que falta em cada uma (A255).
      status: ACTIVE_WORK_ORDER_STATUSES[0],
    });
    expect((await teamRow(s)).departmentId).toBe(s.worksId);

    // Encerradas as atividades, a troca passa.
    const free = await seed();
    await activeWorkOrder(free, 'completed');
    await activeWorkOrder(free, 'cancelled');
    const moved = await call(
      'PATCH',
      `/panel/teams/${free.teamId}`,
      free.adminId,
      free.tenantId,
      moveBody(free.infraId),
    );
    expect(moved.statusCode).toBe(200);
  });

  it('a lista vem com no máximo 10 atividades e a contagem total', async () => {
    const s = await seed();
    for (let i = 0; i < 12; i += 1) await activeWorkOrder(s, 'assigned', `Rua ${i}`);
    const res = await call('POST', `/panel/teams/${s.teamId}/deactivate`, s.adminId, s.tenantId);
    expect(res.statusCode).toBe(409);
    const body = teamErrorBodySchema.parse(res.json());
    expect(body.count).toBe(12);
    expect(body.items).toHaveLength(10);
    expect((await teamRow(s)).active).toBe(true);
  });

  it('lista as atividades em andamento antes da ação (as mesmas da recusa); fora do alcance é 404', async () => {
    const s = await seed();
    const free = await call('GET', `/panel/teams/${s.teamId}/active-work`, s.adminId, s.tenantId);
    expect(free.statusCode).toBe(200);
    expect(teamActiveWorkResponseSchema.parse(free.json())).toEqual({ count: 0, items: [] });

    await activeWorkOrder(s, 'completed');
    for (let i = 0; i < 12; i += 1) await activeWorkOrder(s, 'assigned', `Rua ${i}`);
    const res = await call(
      'GET',
      `/panel/teams/${s.teamId}/active-work`,
      s.worksManagerId,
      s.tenantId,
    );
    expect(res.statusCode).toBe(200);
    const work = teamActiveWorkResponseSchema.parse(res.json());
    expect(work.count).toBe(12);
    expect(work.items).toHaveLength(10);
    expect(work.items[0]!.title).toBe('Buraco · Rua 0');
    const refused = await call(
      'POST',
      `/panel/teams/${s.teamId}/deactivate`,
      s.adminId,
      s.tenantId,
    );
    expect(teamErrorBodySchema.parse(refused.json()).items).toEqual(work.items);

    const outside = await call(
      'GET',
      `/panel/teams/${s.teamId}/active-work`,
      s.infraManagerId,
      s.tenantId,
    );
    expect(outside.statusCode).toBe(404);
  });

  it('equipe desativada não muda de secretaria (409 team_inactive), mas pode ser renomeada', async () => {
    const s = await seed();
    await fx.deactivateTeam(s.tenantId, s.teamId);
    const move = await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.adminId,
      s.tenantId,
      moveBody(s.infraId),
    );
    expect(move.statusCode).toBe(409);
    expect(move.json()).toEqual({ code: 'team_inactive' });

    const rename = await call('PATCH', `/panel/teams/${s.teamId}`, s.adminId, s.tenantId, {
      name: 'Asfalto (antiga)',
      baseAddress: null,
      baseLocation: null,
    });
    expect(rename.statusCode).toBe(200);
    expect(teamSummarySchema.parse(rename.json())).toMatchObject({
      name: 'Asfalto (antiga)',
      active: false,
    });
  });
});

describe('desativar e reativar equipe (#23)', () => {
  it('desativa, é idempotente e grava um só evento; vínculos ficam', async () => {
    const s = await seed();
    const agentId = await fx.addAgent(s.tenantId, s.teamId, 'active');

    const first = await call(
      'POST',
      `/panel/teams/${s.teamId}/deactivate`,
      s.worksManagerId,
      s.tenantId,
    );
    expect(first.statusCode).toBe(200);
    const team = teamSummarySchema.parse(first.json());
    expect(team.active).toBe(false);
    expect(team.deactivatedAt).not.toBeNull();
    expect(team.agentCount).toBe(1);

    const again = await call('POST', `/panel/teams/${s.teamId}/deactivate`, s.adminId, s.tenantId);
    expect(again.statusCode).toBe(200);
    expect((await events(s)).map((e) => e.kind)).toEqual(['deactivated']);

    // A lista continua trazendo a equipe, marcada como desativada.
    const list = await call('GET', '/panel/teams', s.adminId, s.tenantId);
    expect(list.json().items.find((row: { id: string }) => row.id === s.teamId)).toMatchObject({
      active: false,
    });
    expect(agentId).toBeTruthy();
  });

  it('gestor de outra secretaria não desativa (404)', async () => {
    const s = await seed();
    const res = await call(
      'POST',
      `/panel/teams/${s.teamId}/deactivate`,
      s.infraManagerId,
      s.tenantId,
    );
    expect(res.statusCode).toBe(404);
    expect((await teamRow(s)).active).toBe(true);
  });

  it('com atividade em qualquer status em andamento a desativação é recusada', async () => {
    for (const status of ACTIVE_WORK_ORDER_STATUSES) {
      const s = await seed();
      await activeWorkOrder(s, status);
      const res = await call('POST', `/panel/teams/${s.teamId}/deactivate`, s.adminId, s.tenantId);
      expect(res.statusCode, status).toBe(409);
      expect(res.json()).toMatchObject({ code: 'team_has_active_work_orders', count: 1 });
      expect((await teamRow(s)).active).toBe(true);
    }
  });

  it('gestor: de outra secretaria não reativa (404); destino fora do alcance é 422', async () => {
    const s = await seed();
    await fx.deactivateTeam(s.tenantId, s.teamId);

    const other = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.infraManagerId,
      s.tenantId,
      {},
    );
    expect(other.statusCode).toBe(404);

    const outOfScope = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.worksManagerId,
      s.tenantId,
      { departmentId: s.infraId },
    );
    expect(outOfScope.statusCode).toBe(422);
    expect(outOfScope.json()).toEqual({ code: 'department_not_eligible' });
    expect(await teamRow(s)).toMatchObject({ active: false, departmentId: s.worksId });

    const both = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.bothManagerId,
      s.tenantId,
      { departmentId: s.infraId },
    );
    expect(both.statusCode).toBe(200);
    expect(await teamRow(s)).toMatchObject({ active: true, departmentId: s.infraId });
  });

  it('reativa na mesma secretaria; já ativa é idempotente', async () => {
    const s = await seed();
    await call('POST', `/panel/teams/${s.teamId}/deactivate`, s.adminId, s.tenantId);
    const res = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.adminId,
      s.tenantId,
      {},
    );
    expect(res.statusCode).toBe(200);
    expect(teamSummarySchema.parse(res.json())).toMatchObject({
      active: true,
      deactivatedAt: null,
      departmentId: s.worksId,
    });
    const again = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.adminId,
      s.tenantId,
      {},
    );
    expect(again.statusCode).toBe(200);
    // Já ativa, mas o pedido trocaria a secretaria: avisa em vez de ignorar.
    const otherDepartment = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.adminId,
      s.tenantId,
      { departmentId: s.infraId },
    );
    expect(otherDepartment.statusCode).toBe(409);
    expect(otherDepartment.json()).toEqual({ code: 'team_already_active' });
    expect((await teamRow(s)).departmentId).toBe(s.worksId);
    expect((await events(s)).map((e) => [e.kind, e.fromDepartmentId, e.toDepartmentId])).toEqual([
      ['deactivated', null, null],
      ['reactivated', null, null],
    ]);
  });

  it('secretaria desligada: reativar exige outra (departmentInactive) e grava a troca', async () => {
    const s = await seed();
    await call('POST', `/panel/teams/${s.teamId}/deactivate`, s.adminId, s.tenantId);
    await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, s.worksId)),
    );

    const without = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.adminId,
      s.tenantId,
      {},
    );
    expect(without.statusCode).toBe(422);
    expect(without.json()).toEqual({ code: 'department_not_eligible', departmentInactive: true });

    const offTarget = await call(
      'POST',
      `/panel/teams/${s.teamId}/reactivate`,
      s.adminId,
      s.tenantId,
      {
        departmentId: s.worksId,
      },
    );
    expect(offTarget.statusCode).toBe(422);
    expect(offTarget.json()).toEqual({ code: 'department_not_eligible' });

    const ok = await call('POST', `/panel/teams/${s.teamId}/reactivate`, s.adminId, s.tenantId, {
      departmentId: s.infraId,
    });
    expect(ok.statusCode).toBe(200);
    expect(teamSummarySchema.parse(ok.json())).toMatchObject({
      active: true,
      departmentId: s.infraId,
    });
    expect((await events(s)).at(-1)).toMatchObject({
      kind: 'reactivated',
      fromDepartmentId: s.worksId,
      toDepartmentId: s.infraId,
    });
  });
});

describe('histórico, nome e auditoria (#23)', () => {
  it('histórico mais recente primeiro, com nomes; fora do alcance é 404', async () => {
    const s = await seed();
    await call(
      'PATCH',
      `/panel/teams/${s.teamId}`,
      s.bothManagerId,
      s.tenantId,
      moveBody(s.infraId),
    );
    await call('POST', `/panel/teams/${s.teamId}/deactivate`, s.adminId, s.tenantId);

    const res = await call('GET', `/panel/teams/${s.teamId}/events`, s.adminId, s.tenantId);
    expect(res.statusCode).toBe(200);
    const { items } = teamEventsResponseSchema.parse(res.json());
    expect(items.map((e) => e.kind)).toEqual(['deactivated', 'moved']);
    expect(items[1]).toMatchObject({
      fromDepartmentName: 'Obras',
      toDepartmentName: 'Infraestrutura',
      actorName: 'Gestor Dois',
      actorRole: 'manager',
    });

    const outside = await call(
      'GET',
      `/panel/teams/${s.teamId}/events`,
      s.worksManagerId,
      s.tenantId,
    );
    expect(outside.statusCode).toBe(404);
  });

  it('nome de equipe desativada continua ocupado e a recusa diz qual é', async () => {
    const s = await seed();
    await fx.deactivateTeam(s.tenantId, s.teamId);
    const create = await call('POST', '/panel/teams', s.adminId, s.tenantId, {
      name: 'ASFALTO',
      departmentId: s.worksId,
      baseAddress: null,
      baseLocation: null,
    });
    expect(create.statusCode).toBe(409);
    expect(create.json()).toEqual({ code: 'team_name_taken', inactiveTeamId: s.teamId });

    // Colisão com equipe ativa: sem inactiveTeamId.
    const otherId = await fx.addTeam(s.tenantId, { departmentId: s.worksId, name: 'Poda' });
    const rename = await call('PATCH', `/panel/teams/${otherId}`, s.adminId, s.tenantId, {
      name: 'asfalto',
      baseAddress: null,
      baseLocation: null,
    });
    expect(rename.json()).toEqual({ code: 'team_name_taken', inactiveTeamId: s.teamId });
    const active = await call('POST', '/panel/teams', s.adminId, s.tenantId, {
      name: 'poda',
      departmentId: s.worksId,
      baseAddress: null,
      baseLocation: null,
    });
    expect(active.json()).toEqual({ code: 'team_name_taken' });

    // Gestor de outra secretaria: não recebe o id de uma equipe que não alcança.
    const outOfScope = await call('POST', '/panel/teams', s.infraManagerId, s.tenantId, {
      name: 'Asfalto',
      departmentId: s.infraId,
      baseAddress: null,
      baseLocation: null,
    });
    expect(outOfScope.statusCode).toBe(409);
    expect(outOfScope.json()).toEqual({ code: 'team_name_taken' });
  });

  it('modo suporte audita mover, desativar e reativar (não o que não mudou); editar só o nome segue team.update', async () => {
    const s = await seed();
    const supportId = await fx.newStaff('support');
    const audit = () =>
      withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
        tx
          .select({ action: staffAuditEvents.action, targetId: staffAuditEvents.targetId })
          .from(staffAuditEvents)
          .where(
            and(
              eq(staffAuditEvents.tenantId, s.tenantId),
              eq(staffAuditEvents.staffUserId, supportId),
            ),
          )
          .orderBy(asc(staffAuditEvents.createdAt)),
      );

    await call('PATCH', `/panel/teams/${s.teamId}`, supportId, s.tenantId, {
      name: 'Asfalto 2',
      baseAddress: null,
      baseLocation: null,
    });
    await call('PATCH', `/panel/teams/${s.teamId}`, supportId, s.tenantId, {
      ...moveBody(s.infraId),
      name: 'Asfalto 2',
    });
    await call('POST', `/panel/teams/${s.teamId}/deactivate`, supportId, s.tenantId);
    // Já desativada / já ativa: 200 sem mudança, e sem linha na auditoria.
    const again = await call('POST', `/panel/teams/${s.teamId}/deactivate`, supportId, s.tenantId);
    expect(again.statusCode).toBe(200);
    await call('POST', `/panel/teams/${s.teamId}/reactivate`, supportId, s.tenantId, {});
    await call('POST', `/panel/teams/${s.teamId}/reactivate`, supportId, s.tenantId, {});
    // Uma ação real no fim: quando ela aparece, as de antes já foram (ou não) gravadas.
    await call('POST', `/panel/teams/${s.teamId}/deactivate`, supportId, s.tenantId);

    // A auditoria grava depois da resposta (onResponse).
    await vi.waitFor(async () => {
      expect(await audit()).toEqual(
        ['team.update', 'team.move', 'team.deactivate', 'team.reactivate', 'team.deactivate'].map(
          (action) => ({ action, targetId: s.teamId }),
        ),
      );
    });
    expect((await events(s)).map((e) => e.actorRole)).toEqual(['staff', 'staff', 'staff', 'staff']);

    // A prefeitura vê o que o suporte fez, como "Equipe Alô Cidadão" (o RLS esconde a conta).
    const history = await call('GET', `/panel/teams/${s.teamId}/events`, s.adminId, s.tenantId);
    expect(history.statusCode).toBe(200);
    expect(
      teamEventsResponseSchema
        .parse(history.json())
        .items.map((e) => [e.kind, e.actorName, e.actorRole]),
    ).toEqual([
      ['deactivated', 'Equipe Alô Cidadão', 'staff'],
      ['reactivated', 'Equipe Alô Cidadão', 'staff'],
      ['deactivated', 'Equipe Alô Cidadão', 'staff'],
      ['moved', 'Equipe Alô Cidadão', 'staff'],
    ]);
  });
});

describe('corridas com a atribuição e o desligamento (#23)', () => {
  /**
   * Espera a requisição concorrente parar na trava (e não um tempo fixo): sem isso, numa máquina
   * lenta ela chegaria depois do commit e o teste passaria sem exercitar a trava.
   */
  async function waitForLockWait() {
    await vi.waitFor(
      async () => {
        const result = await owner.db.execute<{ n: number }>(sql`
          SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname = current_database() AND wait_event_type = 'Lock'
        `);
        expect(result.rows[0]!.n).toBeGreaterThan(0);
      },
      { timeout: 10_000, interval: 25 },
    );
  }

  async function triageOccurrence(s: Seed) {
    const occurrenceId = await fx.addOccurrence(s.tenantId, {
      categoryId: s.potholeId,
      at: CENTER,
    });
    await fx.addRequest(s.tenantId, {
      occurrenceId,
      categoryId: s.potholeId,
      citizenId: s.citizenId,
      at: CENTER,
    });
    return occurrenceId;
  }

  it('atribuição em curso (FOR SHARE) faz a troca esperar e contar a OS criada', async () => {
    const s = await seed();
    const occurrenceId = await triageOccurrence(s);
    let move: ReturnType<typeof call> | undefined;

    // Simula a atribuição: lê a equipe com FOR SHARE, a troca começa e espera, a OS é criada.
    await withContext(appDb.db, { tenantId: s.tenantId, userId: s.adminId }, async (tx) => {
      await tx.select().from(teams).where(eq(teams.id, s.teamId)).for('share');
      move = call('PATCH', `/panel/teams/${s.teamId}`, s.adminId, s.tenantId, moveBody(s.infraId));
      await waitForLockWait();
      await tx
        .insert(workOrders)
        .values({ tenantId: s.tenantId, occurrenceId, teamId: s.teamId, status: 'assigned' });
    });

    const res = await move!;
    expect(res.statusCode).toBe(409);
    expect(res.json()).toMatchObject({ code: 'team_has_active_work_orders', count: 1 });
    expect((await teamRow(s)).departmentId).toBe(s.worksId);
  });

  it('troca em curso (FOR UPDATE) faz a atribuição esperar e recusar a equipe', async () => {
    const s = await seed();
    const occurrenceId = await triageOccurrence(s);
    let assign: ReturnType<typeof call> | undefined;

    await withContext(appDb.db, { tenantId: s.tenantId, userId: s.adminId }, async (tx) => {
      await tx.select().from(teams).where(eq(teams.id, s.teamId)).for('update');
      assign = call('POST', `/panel/occurrences/${occurrenceId}/assign`, s.adminId, s.tenantId, {
        teamId: s.teamId,
        dueDate: new Date().toISOString().slice(0, 10),
        instructions: null,
      });
      await waitForLockWait();
      await tx.update(teams).set({ departmentId: s.infraId }).where(eq(teams.id, s.teamId));
    });

    const res = await assign!;
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'team_not_eligible' });
    const orders = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx.select().from(workOrders).where(eq(workOrders.occurrenceId, occurrenceId)),
    );
    expect(orders).toHaveLength(0);
  });

  it('desativação em curso faz a atribuição esperar e recusar a equipe', async () => {
    const s = await seed();
    const occurrenceId = await triageOccurrence(s);
    let assign: ReturnType<typeof call> | undefined;

    await withContext(appDb.db, { tenantId: s.tenantId, userId: s.adminId }, async (tx) => {
      await tx.select().from(teams).where(eq(teams.id, s.teamId)).for('update');
      assign = call('POST', `/panel/occurrences/${occurrenceId}/assign`, s.adminId, s.tenantId, {
        teamId: s.teamId,
        dueDate: new Date().toISOString().slice(0, 10),
        instructions: null,
      });
      await waitForLockWait();
      await tx
        .update(teams)
        .set({ active: false, deactivatedAt: new Date() })
        .where(eq(teams.id, s.teamId));
    });

    const res = await assign!;
    expect(res.statusCode).toBe(422);
    expect(res.json()).toEqual({ code: 'team_not_eligible' });
  });

  it('desativação em curso faz o cadastro e o "adicionar a outra equipe" esperarem e recusarem', async () => {
    const s = await seed();
    const agentId = await fx.addAgent(
      s.tenantId,
      await fx.addTeam(s.tenantId, {
        departmentId: s.worksId,
        name: 'Tapa-buraco',
      }),
      'active',
    );
    let create: ReturnType<typeof call> | undefined;
    let addTeam: ReturnType<typeof call> | undefined;

    await withContext(appDb.db, { tenantId: s.tenantId, userId: s.adminId }, async (tx) => {
      await tx.select().from(teams).where(eq(teams.id, s.teamId)).for('update');
      create = call('POST', `/panel/teams/${s.teamId}/agents`, s.adminId, s.tenantId, {
        name: 'Agente Novo',
        phone: `+5541976${String(Date.now() % 1_000_000).padStart(6, '0')}`,
        email: `agente.${Date.now()}.23@teste.dev`,
      });
      addTeam = call('PATCH', `/panel/agents/${agentId}`, s.adminId, s.tenantId, {
        action: 'add_team',
        teamId: s.teamId,
      });
      await vi.waitFor(
        async () => {
          const result = await owner.db.execute<{ n: number }>(sql`
            SELECT count(*)::int AS n FROM pg_stat_activity
            WHERE datname = current_database() AND wait_event_type = 'Lock'
          `);
          expect(result.rows[0]!.n).toBeGreaterThanOrEqual(2);
        },
        { timeout: 10_000, interval: 25 },
      );
      await tx
        .update(teams)
        .set({ active: false, deactivatedAt: new Date() })
        .where(eq(teams.id, s.teamId));
    });

    for (const res of [await create!, await addTeam!]) {
      expect(res.statusCode).toBe(422);
      expect(res.json()).toEqual({ code: 'team_not_eligible' });
    }
    const members = await withContext(owner.db, { tenantId: s.tenantId }, (tx) =>
      tx.select().from(schema.teamMembers).where(eq(schema.teamMembers.teamId, s.teamId)),
    );
    expect(members).toHaveLength(0);
  });

  it('desligar a secretaria durante a reativação: a reativação é recusada', async () => {
    const s = await seed();
    await fx.deactivateTeam(s.tenantId, s.teamId);
    let reactivate: ReturnType<typeof call> | undefined;

    // Simula o desligamento (Admin da plataforma): trava a secretaria e a desliga.
    await withContext(owner.db, { tenantId: s.tenantId }, async (tx) => {
      await tx.select().from(departments).where(eq(departments.id, s.worksId)).for('update');
      reactivate = call('POST', `/panel/teams/${s.teamId}/reactivate`, s.adminId, s.tenantId, {});
      await waitForLockWait();
      await tx.update(departments).set({ active: false }).where(eq(departments.id, s.worksId));
    });

    const res = await reactivate!;
    expect(res.statusCode).toBe(422);
    // Exato, sem departmentInactive: a recusa veio do gatilho, depois da espera.
    expect(res.json()).toEqual({ code: 'department_not_eligible' });
    expect((await teamRow(s)).active).toBe(false);
  });
});
