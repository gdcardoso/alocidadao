import { describe, expect, it } from 'vitest';
import { nodeDb } from '../offline/node-db';
import { migrateOutbox } from '../offline/outbox-schema';
import { TENANT_A, TENANT_B, makeCard, makeDetail, wo } from './test-helpers';
import { AgentWorkOrderStore, withOpeningDefaults } from './work-order-store';

async function newStore(now = () => 1000) {
  const db = nodeDb();
  await migrateOutbox(db, async () => null);
  return { db, store: new AgentWorkOrderStore(db, now) };
}

describe('AgentWorkOrderStore', () => {
  it('replaces the cards of one tenant and keeps the others', async () => {
    const { store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(1) }), makeCard({ id: wo(2) })]);
    await store.replaceTenant(TENANT_B, [makeCard({ id: wo(3), tenantId: TENANT_B })]);

    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(2), status: 'in_execution' })]);

    const ids = (await store.list()).map((c) => [c.id, c.status]);
    expect(ids).toEqual([
      [wo(2), 'in_execution'],
      [wo(3), 'assigned'],
    ]);
  });

  it('keeps the saved detail when the card is refreshed and drops it with the card', async () => {
    const { store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard()]);
    const detail = makeDetail({ status: 'in_execution' });
    await store.saveDetail(detail);
    expect(await store.detail(wo(1))).toEqual(detail);
    // O detalhe traz o cartão mais novo também.
    expect((await store.list())[0]?.status).toBe('in_execution');

    await store.replaceTenant(TENANT_A, [makeCard({ reportCount: 7 })]);
    expect(await store.detail(wo(1))).toEqual(detail);

    await store.replaceTenant(TENANT_A, []);
    expect(await store.detail(wo(1))).toBeNull();
    expect(await store.list()).toEqual([]);
  });

  it('saveDetail keeps the route block (#13), so the list shows it offline', async () => {
    const { store } = await newStore();
    const route = {
      id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
      name: 'Setor Norte',
      position: 2,
      total: 5,
    };
    await store.replaceTenant(TENANT_A, [makeCard({ route })]);
    await store.saveDetail(makeDetail({ status: 'in_execution', route }));
    expect((await store.list())[0]?.route).toEqual(route);
  });

  it('saveDetail keeps the contest return flag (M03), so the list badge survives the cache', async () => {
    const { store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard({ contested: true })]);
    const contest = { at: '2026-10-22T13:00:00.000Z', comment: 'Voltou', previousNote: null };
    await store.saveDetail(makeDetail({ contest }));
    expect((await store.list())[0]?.contested).toBe(true);
    await store.saveDetail(makeDetail({ contest: null }));
    expect((await store.list())[0]?.contested).toBe(false);
  });

  it('saveDetail guarda o problema no cartão, para a lista mostrar sem rede', async () => {
    const { store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard()]);
    await store.saveDetail(makeDetail({ problemName: 'Patrolamento' }));
    expect((await store.list())[0]?.problemName).toBe('Patrolamento');
  });

  it('detalhe de antes do catálogo abre com problema, respostas e anonimato vazios', async () => {
    const { db, store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard()]);
    const detail = makeDetail();
    // Como o app gravava antes do catálogo de atividades: relato só com texto e data.
    const old = {
      ...detail,
      reports: [{ description: 'Buraco grande', createdAt: '2026-10-23T10:00:00.000Z' }],
    };
    await db.runAsync('UPDATE agent_work_orders SET detail_json = ? WHERE id = ?', [
      JSON.stringify(old),
      wo(1),
    ]);
    expect((await store.detail(wo(1)))?.reports).toEqual([
      {
        description: 'Buraco grande',
        createdAt: '2026-10-23T10:00:00.000Z',
        problem: null,
        answers: [],
        anonymous: false,
      },
    ]);
    // O detalhe novo passa igual.
    expect(withOpeningDefaults(detail)).toEqual(detail);
  });

  it('removes one work order and the tenants the agent left', async () => {
    const { store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(1) }), makeCard({ id: wo(2) })]);
    await store.replaceTenant(TENANT_B, [makeCard({ id: wo(3), tenantId: TENANT_B })]);

    await store.remove(wo(1));
    await store.keepTenants([TENANT_A]);

    expect((await store.list()).map((c) => c.id)).toEqual([wo(2)]);
  });

  it('keeps only the tenants of me.agentTenants and clears all without any', async () => {
    const { store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(1) })]);
    await store.replaceTenant(TENANT_B, [makeCard({ id: wo(2), tenantId: TENANT_B })]);
    await store.markSeen(wo(1), '2026-10-24T10:00:00.000Z');

    await store.keepOnlyAgentTenants([TENANT_B]);
    expect((await store.list()).map((c) => c.id)).toEqual([wo(2)]);

    // Vínculo encerrado em todas as prefeituras: nada da prefeitura fica no aparelho.
    await store.keepOnlyAgentTenants([]);
    expect(await store.list()).toEqual([]);
    expect((await store.seenKeys()).size).toBe(0);
  });

  it('remembers opened work orders by id and assignment', async () => {
    const { store } = await newStore();
    await store.markSeen(wo(1), '2026-10-24T10:00:00.000Z');
    await store.markSeen(wo(1), '2026-10-24T10:00:00.000Z');
    expect([...(await store.seenKeys())]).toEqual([`${wo(1)}:2026-10-24T10:00:00.000Z`]);
  });

  it('skips unreadable rows and clears everything', async () => {
    const { db, store } = await newStore();
    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(1) }), makeCard({ id: wo(2) })]);
    db.raw.prepare(`UPDATE agent_work_orders SET card_json = '{x' WHERE id = ?`).run(wo(1));
    expect((await store.list()).map((c) => c.id)).toEqual([wo(2)]);

    await store.markSeen(wo(2), '2026-10-24T10:00:00.000Z');
    await store.clear();
    expect(await store.list()).toEqual([]);
    expect((await store.seenKeys()).size).toBe(0);
  });

  it('diz quando o cache recebeu dados do servidor pela última vez (audit F9)', async () => {
    let at = 1000;
    const { store } = await newStore(() => at);
    expect(await store.lastUpdatedAt()).toBeNull();
    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(1) })]);
    at = 5000;
    await store.replaceTenant(TENANT_B, [makeCard({ id: wo(2), tenantId: TENANT_B })]);
    expect(await store.lastUpdatedAt()).toBe(5000);
  });
});
