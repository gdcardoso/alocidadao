import { randomInt, randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, geoPoint, withContext, type Transaction } from './client.js';
import {
  departments,
  memberships,
  notificationOutbox,
  occurrences,
  requests,
  routes,
  statusEvents,
  teamMembers,
  teams,
  tenants,
  users,
  workOrders,
} from './schema.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';
import { insertTestCategory } from './testing.js';

// Roteiros (#13, migração 0066): RLS e GRANT de routes, CHECK e posição deferível das paradas,
// aviso por parada suprimido e a push única de notify_route_assigned.

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);
const POINT = { lat: -16.68, lng: -49.25 };

interface Town {
  tenantId: string;
  departmentId: string;
  categoryId: string;
  teamId: string;
  manager: string;
  agent: string;
  otherAgent: string;
  inactiveAgent: string;
}

let town: Town;
let otherTenantId: string;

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

async function seedUser(label: string) {
  const [user] = await owner.db
    .insert(users)
    .values({
      name: label,
      email: `${label}.${randomUUID()}@teste.dev`,
      phone: `+5562${String(randomInt(100_000_000, 999_999_999))}`,
    })
    .returning();
  return user!.id;
}

async function seedTenant(label: string) {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({
      name: `Município Roteiros ${label}`,
      displayName: `Prefeitura Roteiros ${label}`,
      city: `Roteiros ${label}`,
      state: 'GO',
      ibgeCode: String(randomInt(5_200_000, 5_299_999)),
      status: 'active',
    })
    .returning();
  return tenant!.id;
}

async function seedTown(label: string): Promise<Town> {
  const tenantId = await seedTenant(label);
  const [department] = await owner.db
    .insert(departments)
    .values({ tenantId, name: 'Obras' })
    .returning();
  const category = await insertTestCategory(owner.db, {
    tenantId,
    departmentId: department!.id,
    name: 'Buraco na via',
  });
  const [team] = await owner.db
    .insert(teams)
    .values({ tenantId, departmentId: department!.id, name: 'Tapa-buraco' })
    .returning();
  const manager = await seedUser('gestor');
  const agent = await seedUser('agente');
  const otherAgent = await seedUser('agente-2');
  const inactiveAgent = await seedUser('agente-inativo');
  await owner.db.insert(memberships).values([
    { tenantId, userId: manager, role: 'manager', status: 'active' },
    { tenantId, userId: agent, role: 'field_agent', status: 'active' },
    { tenantId, userId: otherAgent, role: 'field_agent', status: 'active' },
    { tenantId, userId: inactiveAgent, role: 'field_agent', status: 'inactive' },
  ]);
  await owner.db
    .insert(teamMembers)
    .values(
      [agent, otherAgent, inactiveAgent].map((userId) => ({ tenantId, teamId: team!.id, userId })),
    );
  return {
    tenantId,
    departmentId: department!.id,
    categoryId: category!.id,
    teamId: team!.id,
    manager,
    agent,
    otherAgent,
    inactiveAgent,
  };
}

const asManager = <T>(fn: (tx: Transaction) => Promise<T>) =>
  withContext(app.db, { tenantId: town.tenantId, userId: town.manager }, fn);

/** Ocorrência na triagem com uma solicitação (o protocolo vem dela). */
async function occurrenceWithRequest() {
  const citizen = await seedUser('cidadao');
  const [occurrence] = await owner.db
    .insert(occurrences)
    .values({ tenantId: town.tenantId, categoryId: town.categoryId, location: geoPoint(POINT) })
    .returning();
  const request = await withContext(owner.db, { tenantId: town.tenantId }, async (tx) => {
    const [row] = await tx
      .insert(requests)
      .values({
        tenantId: town.tenantId,
        citizenId: citizen,
        categoryId: town.categoryId,
        occurrenceId: occurrence!.id,
        description: 'Buraco grande',
        location: geoPoint(POINT),
        gpsLocation: geoPoint(POINT),
      })
      .returning();
    return row!;
  });
  return { occurrenceId: occurrence!.id, protocol: request.protocol };
}

async function newRoute(tx: Transaction, name = 'Buracos do Centro') {
  const [route] = await tx
    .insert(routes)
    .values({
      tenantId: town.tenantId,
      name,
      departmentId: town.departmentId,
      teamId: town.teamId,
      dueAt: new Date(Date.now() + 86_400_000),
      createdBy: town.manager,
    })
    .returning();
  return route!.id;
}

/** Atribui como a API: work order (com ou sem roteiro) e o evento de criação. */
async function assign(
  tx: Transaction,
  occurrenceId: string,
  stop?: { routeId: string; position: number },
) {
  const [order] = await tx
    .insert(workOrders)
    .values({
      tenantId: town.tenantId,
      occurrenceId,
      teamId: town.teamId,
      routeId: stop?.routeId,
      routePosition: stop?.position,
    })
    .returning();
  await tx.insert(statusEvents).values({
    tenantId: town.tenantId,
    occurrenceId,
    workOrderId: order!.id,
    toStatus: 'assigned',
    actorUserId: town.manager,
  });
  return order!.id;
}

async function outboxOf(filter: { workOrderId?: string; kind?: string; tenantId?: string }) {
  return owner.db
    .select({
      userId: notificationOutbox.userId,
      kind: notificationOutbox.kind,
      protocol: notificationOutbox.protocol,
      workOrderId: notificationOutbox.workOrderId,
      details: notificationOutbox.details,
    })
    .from(notificationOutbox)
    .where(
      and(
        filter.workOrderId ? eq(notificationOutbox.workOrderId, filter.workOrderId) : undefined,
        filter.kind ? eq(notificationOutbox.kind, filter.kind) : undefined,
        eq(notificationOutbox.tenantId, filter.tenantId ?? town.tenantId),
      ),
    );
}

beforeAll(async () => {
  town = await seedTown('A');
  otherTenantId = await seedTenant('B');
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('routes (0066)', () => {
  it('app_user cria e lê roteiros da própria prefeitura; não altera nem apaga', async () => {
    const routeId = await asManager((tx) => newRoute(tx));
    const mine = await asManager((tx) => tx.select().from(routes).where(eq(routes.id, routeId)));
    expect(mine).toHaveLength(1);

    const fromOther = await withContext(app.db, { tenantId: otherTenantId }, (tx) =>
      tx.select().from(routes).where(eq(routes.id, routeId)),
    );
    expect(fromOther).toEqual([]);

    expect(
      await dbError(
        asManager((tx) => tx.update(routes).set({ name: 'Outro' }).where(eq(routes.id, routeId))),
      ),
    ).toMatch(/permission denied/);
    expect(
      await dbError(asManager((tx) => tx.delete(routes).where(eq(routes.id, routeId)))),
    ).toMatch(/permission denied/);
  });

  it('recusa roteiro de outra prefeitura e nome vazio', async () => {
    expect(
      await dbError(
        withContext(app.db, { tenantId: otherTenantId, userId: town.manager }, (tx) =>
          tx.insert(routes).values({
            tenantId: town.tenantId,
            name: 'Invasor',
            departmentId: town.departmentId,
            teamId: town.teamId,
            dueAt: new Date(),
            createdBy: town.manager,
          }),
        ),
      ),
    ).toMatch(/row-level security/);
    expect(await dbError(asManager((tx) => newRoute(tx, '   ')))).toMatch(/routes_name_check/);
  });
});

describe('paradas em work_orders (0066)', () => {
  it('route_id e route_position andam juntos, de 1 a 25; tirar sem roteiro é recusado', async () => {
    const { occurrenceId } = await occurrenceWithRequest();
    const routeId = await asManager((tx) => newRoute(tx));
    const insert = (values: Partial<typeof workOrders.$inferInsert>) =>
      asManager((tx) =>
        tx.insert(workOrders).values({
          tenantId: town.tenantId,
          occurrenceId,
          teamId: town.teamId,
          ...values,
        }),
      );
    expect(await dbError(insert({ routeId }))).toMatch(/work_orders_route_check/);
    expect(await dbError(insert({ routePosition: 1 }))).toMatch(/work_orders_route_check/);
    expect(await dbError(insert({ routeId, routePosition: 26 }))).toMatch(
      /work_orders_route_check/,
    );
    expect(await dbError(insert({ routeRemovedAt: new Date() }))).toMatch(
      /work_orders_route_check/,
    );
  });

  it('posição única entre as paradas ainda no roteiro, conferida no fim da transação', async () => {
    const a = await occurrenceWithRequest();
    const b = await occurrenceWithRequest();
    const c = await occurrenceWithRequest();
    const { routeId, first, second } = await asManager(async (tx) => {
      const id = await newRoute(tx);
      return {
        routeId: id,
        first: await assign(tx, a.occurrenceId, { routeId: id, position: 1 }),
        second: await assign(tx, b.occurrenceId, { routeId: id, position: 2 }),
      };
    });

    // Trocar as posições na mesma transação passa (a exclusão é deferível).
    await asManager(async (tx) => {
      await tx.update(workOrders).set({ routePosition: 2 }).where(eq(workOrders.id, first));
      await tx.update(workOrders).set({ routePosition: 1 }).where(eq(workOrders.id, second));
    });
    const positions = await owner.db
      .select({ id: workOrders.id, position: workOrders.routePosition })
      .from(workOrders)
      .where(eq(workOrders.routeId, routeId));
    expect(Object.fromEntries(positions.map((row) => [row.id, row.position]))).toEqual({
      [first]: 2,
      [second]: 1,
    });

    // Duas paradas na mesma posição: recusado no COMMIT.
    expect(
      await dbError(asManager((tx) => assign(tx, c.occurrenceId, { routeId, position: 1 }))),
    ).toMatch(/work_orders_route_position_excl/);

    // Parada tirada libera a posição.
    await asManager((tx) =>
      tx.update(workOrders).set({ routeRemovedAt: new Date() }).where(eq(workOrders.id, second)),
    );
    await asManager((tx) => assign(tx, c.occurrenceId, { routeId, position: 1 }));
  });
});

describe('avisos do roteiro (0066)', () => {
  it('atividade avulsa continua avisando os agentes; parada de roteiro não', async () => {
    const loose = await occurrenceWithRequest();
    const stop = await occurrenceWithRequest();
    const { looseOrder, stopOrder } = await asManager(async (tx) => {
      const routeId = await newRoute(tx);
      return {
        looseOrder: await assign(tx, loose.occurrenceId),
        stopOrder: await assign(tx, stop.occurrenceId, { routeId, position: 1 }),
      };
    });
    const looseRows = await outboxOf({ workOrderId: looseOrder });
    expect(looseRows.map((row) => row.userId).toSorted()).toEqual(
      [town.agent, town.otherAgent].toSorted(),
    );
    expect(looseRows.every((row) => row.kind === 'work_order_assigned')).toBe(true);
    expect(await outboxOf({ workOrderId: stopOrder })).toEqual([]);
  });

  it('notify_route_assigned manda uma push por agente ativo, com o protocolo da 1ª parada', async () => {
    const first = await occurrenceWithRequest();
    const second = await occurrenceWithRequest();
    const { routeId, count } = await asManager(async (tx) => {
      const id = await newRoute(tx, 'Setor Sul');
      await assign(tx, second.occurrenceId, { routeId: id, position: 2 });
      await assign(tx, first.occurrenceId, { routeId: id, position: 1 });
      const result = await tx.execute(sql`SELECT notify_route_assigned(${id}) AS n`);
      return { routeId: id, count: Number((result.rows[0] as { n: number }).n) };
    });
    expect(count).toBe(2);
    const rows = (await outboxOf({ kind: 'route_assigned' })).filter(
      (row) => (row.details as { routeId: string }).routeId === routeId,
    );
    expect(rows.map((row) => row.userId).toSorted()).toEqual(
      [town.agent, town.otherAgent].toSorted(),
    );
    for (const row of rows) {
      expect(row).toMatchObject({
        protocol: first.protocol,
        workOrderId: null,
        details: { routeId, routeName: 'Setor Sul', stopCount: 2 },
      });
    }
  });

  it('notify_route_assigned só enxerga roteiros da prefeitura do contexto', async () => {
    const stop = await occurrenceWithRequest();
    const routeId = await asManager(async (tx) => {
      const id = await newRoute(tx);
      await assign(tx, stop.occurrenceId, { routeId: id, position: 1 });
      return id;
    });
    expect(
      await dbError(
        withContext(app.db, { tenantId: otherTenantId }, (tx) =>
          tx.execute(sql`SELECT notify_route_assigned(${routeId})`),
        ),
      ),
    ).toMatch(/route_not_found/);
    expect(await outboxOf({ kind: 'route_assigned', tenantId: otherTenantId })).toEqual([]);
  });

  it('chamar de novo não enfileira outra push; só quem criou pode chamar', async () => {
    const stop = await occurrenceWithRequest();
    const routeId = await asManager(async (tx) => {
      const id = await newRoute(tx);
      await assign(tx, stop.occurrenceId, { routeId: id, position: 1 });
      await tx.execute(sql`SELECT notify_route_assigned(${id})`);
      return id;
    });
    const again = await asManager(async (tx) => {
      const result = await tx.execute(sql`SELECT notify_route_assigned(${routeId}) AS n`);
      return Number((result.rows[0] as { n: number }).n);
    });
    expect(again).toBe(0);
    expect(
      await dbError(
        withContext(app.db, { tenantId: town.tenantId, userId: town.agent }, (tx) =>
          tx.execute(sql`SELECT notify_route_assigned(${routeId})`),
        ),
      ),
    ).toMatch(/route_not_found/);
    const rows = (await outboxOf({ kind: 'route_assigned' })).filter(
      (row) => (row.details as { routeId: string }).routeId === routeId,
    );
    expect(rows).toHaveLength(2);
  });

  it('quem criou não recebe a push, mesmo sendo da equipe', async () => {
    const stop = await occurrenceWithRequest();
    const routeId = await withContext(
      app.db,
      { tenantId: town.tenantId, userId: town.agent },
      async (tx) => {
        const [route] = await tx
          .insert(routes)
          .values({
            tenantId: town.tenantId,
            name: 'Criado pelo agente',
            departmentId: town.departmentId,
            teamId: town.teamId,
            dueAt: new Date(Date.now() + 86_400_000),
            createdBy: town.agent,
          })
          .returning();
        await assign(tx, stop.occurrenceId, { routeId: route!.id, position: 1 });
        await tx.execute(sql`SELECT notify_route_assigned(${route!.id})`);
        return route!.id;
      },
    );
    const rows = (await outboxOf({ kind: 'route_assigned' })).filter(
      (row) => (row.details as { routeId: string }).routeId === routeId,
    );
    expect(rows.map((row) => row.userId)).toEqual([town.otherAgent]);
  });

  it('parada tirada não conta nem dá o protocolo', async () => {
    const removed = await occurrenceWithRequest();
    const kept = await occurrenceWithRequest();
    const routeId = await asManager(async (tx) => {
      const id = await newRoute(tx, 'Com parada tirada');
      const firstOrder = await assign(tx, removed.occurrenceId, { routeId: id, position: 1 });
      await assign(tx, kept.occurrenceId, { routeId: id, position: 2 });
      await tx
        .update(workOrders)
        .set({ routeRemovedAt: new Date() })
        .where(eq(workOrders.id, firstOrder));
      await tx.execute(sql`SELECT notify_route_assigned(${id})`);
      return id;
    });
    const rows = (await outboxOf({ kind: 'route_assigned' })).filter(
      (row) => (row.details as { routeId: string }).routeId === routeId,
    );
    expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      expect(row).toMatchObject({ protocol: kept.protocol, details: { stopCount: 1 } });
    }
  });

  it('ajuste pedido numa parada de roteiro continua avisando os agentes', async () => {
    const stop = await occurrenceWithRequest();
    const workOrderId = await asManager(async (tx) => {
      const id = await newRoute(tx);
      const order = await assign(tx, stop.occurrenceId, { routeId: id, position: 1 });
      await tx.insert(statusEvents).values({
        tenantId: town.tenantId,
        occurrenceId: stop.occurrenceId,
        workOrderId: order,
        fromStatus: 'awaiting_review',
        toStatus: 'rework_requested',
        actorUserId: town.manager,
      });
      return order;
    });
    const rows = await outboxOf({ workOrderId });
    expect(rows.map((row) => row.kind)).toEqual(['work_order_rework', 'work_order_rework']);
  });

  it('roteiro sem paradas não avisa ninguém', async () => {
    const count = await asManager(async (tx) => {
      const routeId = await newRoute(tx);
      const result = await tx.execute(sql`SELECT notify_route_assigned(${routeId}) AS n`);
      return Number((result.rows[0] as { n: number }).n);
    });
    expect(count).toBe(0);
  });
});
