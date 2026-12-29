import type { GeoPoint } from '@alocidadao/shared';
import { describe, expect, it, vi } from 'vitest';
import { nodeDb } from '../offline/node-db';
import type { OutboxItem } from '../offline/outbox';
import { SqliteOutboxStore, migrateOutbox } from '../offline/outbox-schema';
import { makeItem, makeRequestItem } from '../offline/test-helpers';
import {
  offlineBanner,
  seenKey,
  staleBanner,
  teamHeader,
  toAgentList,
  type AgentListInput,
} from './agent-view';
import { routeStopLabel, routeStopSpoken } from './route-label';
import { TENANT_A, TENANT_B, makeCard, wo } from './test-helpers';

const NOW = new Date('2026-10-24T12:00:00.000Z');
const MIN = 60_000;
const ago = (ms: number) => new Date(NOW.getTime() - ms).toISOString();

const HERE: GeoPoint = { lat: -23.55, lng: -46.63 };
/** Ponto a `m` metros ao norte de `HERE`. */
const north = (m: number): GeoPoint => ({ lat: HERE.lat + m / 111_195.08, lng: HERE.lng });

const REMOVE = { kind: 'remove', label: 'Remover envio' };

const list = (over: Partial<AgentListInput>) =>
  toAgentList({ cards: [], queue: [], seen: new Set(), here: HERE, now: NOW, ...over });

describe('agent list', () => {
  it('actionable work orders come first, by distance', () => {
    const cards = [
      makeCard({ id: wo(1), status: 'assigned', location: north(2_800) }),
      makeCard({ id: wo(2), status: 'awaiting_review', location: north(10) }),
      makeCard({ id: wo(3), status: 'in_execution', location: north(350) }),
      makeCard({ id: wo(4), status: 'rework_requested', location: north(1_200) }),
    ];
    const result = list({ cards });
    expect(result.items.map((i) => [i.id, i.distance])).toEqual([
      [wo(3), '350 m'],
      [wo(4), '1,2 km'],
      [wo(1), '2,8 km'],
      [wo(2), '10 m'],
    ]);
    expect(result.summary).toBe('4 atividades · ordenadas pela distância');
  });

  it('without location the list is ordered by due date and says so', () => {
    const cards = [
      makeCard({ id: wo(1), dueAt: null, assignedAt: ago(9 * MIN) }),
      makeCard({ id: wo(2), dueAt: '2026-10-26T12:00:00.000Z', assignedAt: ago(5 * MIN) }),
      // Mesmo prazo: a atribuída há mais tempo vem antes.
      makeCard({ id: wo(3), dueAt: '2026-10-25T12:00:00.000Z', assignedAt: ago(1 * MIN) }),
      makeCard({ id: wo(4), dueAt: '2026-10-25T12:00:00.000Z', assignedAt: ago(2 * MIN) }),
      makeCard({ id: wo(5), dueAt: null, assignedAt: ago(30 * MIN) }),
    ];
    const result = list({ cards, here: null });
    expect(result.items.map((i) => i.id)).toEqual([wo(4), wo(3), wo(2), wo(5), wo(1)]);
    expect(result.items.every((i) => i.distance === null)).toBe(true);
    expect(result.summary).toBe('5 atividades · ordenadas pelo prazo');
    expect(list({ cards: [makeCard()], here: null }).summary).toBe(
      '1 atividade · ordenadas pelo prazo',
    );
  });

  it('read-only work orders go last, newest change first', () => {
    const cards = [
      makeCard({ id: wo(1), status: 'impeded', statusChangedAt: ago(60 * MIN) }),
      makeCard({ id: wo(2), status: 'awaiting_review', statusChangedAt: ago(5 * MIN) }),
      makeCard({ id: wo(3), status: 'assigned', location: north(9_000) }),
    ];
    const result = list({ cards });
    expect(result.items.map((i) => i.id)).toEqual([wo(3), wo(2), wo(1)]);
    expect(result.items.map((i) => [i.badge, i.timeLabel])).toEqual([
      [{ label: 'Atribuída', tone: { bg: 'border', fg: 'textSecondary' } }, 'Chegou há 2 h'],
      [
        { label: 'Aguardando revisão', tone: { bg: 'successSoft', fg: 'success' } },
        'Enviada há 5 min',
      ],
      [{ label: 'Impedida', tone: { bg: 'dangerSoft', fg: 'danger' } }, 'Enviada há 1 h'],
    ]);
  });

  it('o cartão mostra o problema do relato; sem ele (ou em cache antigo), nada', () => {
    const cards = [
      makeCard({ id: wo(1), problemName: 'Tapa-buraco' }),
      makeCard({ id: wo(2), problemName: null }),
      makeCard({ id: wo(3) }),
    ];
    const byId = new Map(list({ cards }).items.map((item) => [item.id, item.problemName]));
    expect(byId.get(wo(1))).toBe('Tapa-buraco');
    expect(byId.get(wo(2))).toBeNull();
    expect(byId.get(wo(3))).toBeNull();
  });

  it('shows the card texts of each status', () => {
    const cards = [
      makeCard({ id: wo(1), status: 'in_execution', statusChangedAt: ago(20 * MIN) }),
      makeCard({ id: wo(2), status: 'rework_requested', statusChangedAt: ago(20 * MIN) }),
      makeCard({ id: wo(3), reportCount: 1 }),
    ];
    const items = list({ cards, here: null }).items;
    const byId = new Map(items.map((i) => [i.id, i]));
    expect(byId.get(wo(1))).toMatchObject({
      badge: { label: 'Em execução', tone: { bg: 'primarySoft', fg: 'primary' } },
      timeLabel: 'Iniciada há 20 min',
      reportsLabel: '6 relatos',
    });
    expect(byId.get(wo(2))).toMatchObject({
      badge: { label: 'Ajuste pedido', tone: { bg: 'warningSoft', fg: 'warning' } },
      timeLabel: 'Devolvido há 20 min',
    });
    expect(byId.get(wo(3))).toMatchObject({
      tenantId: TENANT_A,
      categoryName: 'Buraco na via',
      categoryIcon: 'construction',
      categoryGroup: 'infrastructure',
      address: 'Rua das Flores, 120',
      reportsLabel: '1 relato',
      location: { lat: -23.55, lng: -46.63 },
    });
  });

  it('assigned work order not seen is new, rescheduled one is new again', () => {
    const fresh = makeCard({ id: wo(1), assignedAt: ago(10 * MIN) });
    const opened = makeCard({ id: wo(2), assignedAt: ago(3 * 24 * 60 * MIN) });
    const rescheduled = makeCard({ id: wo(3), assignedAt: ago(1 * MIN) });
    const started = makeCard({ id: wo(4), status: 'in_execution' });
    const seen = new Set([
      seenKey(opened),
      // Aberta antes de o gestor reagendar: a atribuição mudou.
      `${wo(3)}:${ago(2 * 24 * 60 * MIN)}`,
    ]);
    const byId = new Map(
      list({ cards: [fresh, opened, rescheduled, started], seen }).items.map((i) => [i.id, i]),
    );
    expect(byId.get(wo(1))).toMatchObject({ isNew: true, timeLabel: 'Chegou há 10 min' });
    expect(byId.get(wo(2))).toMatchObject({ isNew: false, timeLabel: 'Atribuída há 3 dias' });
    expect(byId.get(wo(3))).toMatchObject({ isNew: true, timeLabel: 'Chegou há 1 min' });
    expect(byId.get(wo(4))?.isNew).toBe(false);
  });

  it('queued start shows in execution and waiting to send', () => {
    const assigned = makeCard({ id: wo(1), location: north(5_000) });
    const toComplete = makeCard({ id: wo(2), status: 'in_execution', location: north(100) });
    const queue = [
      makeItem({ id: 'q1', workOrderId: wo(1), action: 'start', status: 'pending' }),
      makeItem({ id: 'q2', workOrderId: wo(2), action: 'complete', status: 'sending' }),
      // Solicitação do cidadão na fila não mexe na lista do agente.
      makeRequestItem({ status: 'pending' }),
    ];
    const items = list({ cards: [assigned, toComplete], queue }).items;
    expect(items.map((i) => [i.id, i.badge.label, i.timeLabel, i.isNew])).toEqual([
      [wo(1), 'Em execução', 'Aguardando envio', false],
      // Concluída na fila: passa para o fim, só de leitura.
      [wo(2), 'Aguardando revisão', 'Aguardando envio', false],
    ]);
  });

  it('a sent action shows until the list catches up', () => {
    const card = makeCard({ id: wo(1), statusChangedAt: ago(60 * MIN) });
    const sent = makeItem({
      workOrderId: wo(1),
      action: 'start',
      status: 'done',
      occurredAt: ago(2 * MIN),
    });
    expect(list({ cards: [card], queue: [sent] }).items[0]).toMatchObject({
      badge: { label: 'Em execução' },
      timeLabel: 'Iniciada há 2 min',
    });
    // O servidor já mostra a ação: vale o servidor.
    const caughtUp = makeCard({ id: wo(1), status: 'in_execution', statusChangedAt: ago(MIN) });
    expect(list({ cards: [caughtUp], queue: [sent] }).items[0]?.timeLabel).toBe(
      'Iniciada há 1 min',
    );
  });

  it('failed agent action on a cached work order uses the send-again notice', () => {
    const failed = makeItem({ id: 'f1', workOrderId: wo(1), status: 'failed' });
    expect(list({ cards: [makeCard({ id: wo(1) })], queue: [failed] }).notices[0]?.text).toBe(
      'Buraco na via · Rua das Flores, 120: não foi possível enviar. Remova o envio e faça de novo.',
    );
  });

  it('conflito com registro de campo: entregue ao gestor, com "Ok, entendi" (#22)', () => {
    const conflict = makeItem({
      workOrderId: wo(1),
      status: 'conflict',
      lastError: 'completed',
      fieldReportId: 'fr-1',
    });
    expect(list({ cards: [makeCard({ id: wo(1) })], queue: [conflict] }).notices).toEqual([
      expect.objectContaining({
        text: 'Buraco na via · Rua das Flores, 120: esta atividade mudou antes do envio. O que você registrou foi entregue ao gestor.',
        shortText:
          'Esta atividade mudou antes do envio. O que você registrou foi entregue ao gestor.',
        tone: 'delivered',
        actions: [{ kind: 'dismiss', label: 'Ok, entendi' }],
      }),
    ]);
  });

  it('iniciar e concluir sem internet numa atividade que mudou: um aviso só, que leva os dois (#22)', () => {
    const start = makeItem({
      id: 's1',
      workOrderId: wo(1),
      action: 'start',
      status: 'conflict',
      lastError: 'cancelled',
    });
    const complete = makeItem({
      id: 'c1',
      workOrderId: wo(1),
      status: 'conflict',
      lastError: 'cancelled',
      fieldReportId: 'fr-1',
    });
    const other = makeItem({ id: 'o1', workOrderId: wo(2), status: 'conflict', lastError: 'x' });
    const notices = list({
      cards: [makeCard({ id: wo(1) }), makeCard({ id: wo(2) })],
      queue: [start, complete, other],
    }).notices;
    expect(notices).toEqual([
      expect.objectContaining({ itemId: 'c1', alsoClears: ['s1'], tone: 'delivered' }),
      expect.objectContaining({ itemId: 'o1', alsoClears: [], tone: 'problem' }),
    ]);
  });

  it('falha recuperável: "Tentar de novo" e "Remover envio" (#22)', () => {
    const failed = makeItem({ workOrderId: wo(1), status: 'failed', retryable: true });
    expect(list({ cards: [makeCard({ id: wo(1) })], queue: [failed] }).notices).toEqual([
      expect.objectContaining({
        text: 'Buraco na via · Rua das Flores, 120: não foi possível enviar. Tente de novo.',
        tone: 'problem',
        actions: [{ kind: 'retry', label: 'Tentar de novo' }, REMOVE],
      }),
    ]);
  });

  it('conflicting agent action shows the notice and removal deletes its photos', async () => {
    const deletePhotos = vi.fn();
    const db = nodeDb();
    await migrateOutbox(db, async () => null);
    const store = new SqliteOutboxStore(db, deletePhotos);
    const conflict = makeItem({
      id: 'q1',
      workOrderId: wo(1),
      status: 'conflict',
      createdAt: 1,
    });
    // Fora do cache (a atividade saiu da equipe): o texto vem do que o item guardou.
    const failed: OutboxItem = makeItem({
      id: 'q2',
      workOrderId: wo(9),
      status: 'failed',
      createdAt: 2,
    });
    (failed.payload as { display?: unknown }).display = {
      categoryName: 'Iluminação',
      address: null,
    };
    const rejected = makeItem({ id: 'q3', workOrderId: wo(8), status: 'rejected', createdAt: 3 });
    for (const item of [conflict, failed, rejected]) await store.add(item);
    const cards = [makeCard({ id: wo(1) })];

    const before = list({ cards, queue: await store.list() });
    expect(before.notices).toEqual([
      {
        itemId: 'q1',
        alsoClears: [],
        workOrderId: wo(1),
        text: 'Buraco na via · Rua das Flores, 120: o gestor mudou esta atividade e seu envio não foi aplicado.',
        shortText: 'O gestor mudou esta atividade e seu envio não foi aplicado.',
        tone: 'problem',
        actions: [REMOVE],
      },
      {
        itemId: 'q2',
        alsoClears: [],
        workOrderId: wo(9),
        text: 'Iluminação: não foi possível enviar. Remova o envio e faça de novo.',
        shortText: 'Não foi possível enviar. Remova o envio e faça de novo.',
        tone: 'problem',
        actions: [REMOVE],
      },
      {
        itemId: 'q3',
        alsoClears: [],
        workOrderId: wo(8),
        text: 'Atividade: o gestor mudou esta atividade e seu envio não foi aplicado.',
        shortText: 'O gestor mudou esta atividade e seu envio não foi aplicado.',
        tone: 'problem',
        actions: [REMOVE],
      },
    ]);
    // O envio que não foi aplicado não muda o status do cartão.
    expect(before.items[0]?.timeLabel).not.toBe('Aguardando envio');

    await store.remove(before.notices[0]!.itemId);
    expect(deletePhotos).toHaveBeenCalledWith('q1');
    expect(list({ cards, queue: await store.list() }).notices.map((n) => n.itemId)).toEqual([
      'q2',
      'q3',
    ]);
  });

  it('offline banner counts pending sends with singular and plural', () => {
    expect(offlineBanner(true, 3)).toBeNull();
    expect(offlineBanner(false, 0)).toBe('Sem conexão');
    expect(offlineBanner(false, 1)).toBe('Sem conexão · 1 envio aguardando sinal');
    expect(offlineBanner(false, 2)).toBe('Sem conexão · 2 envios aguardando sinal');
  });

  it('cards name their team only when the list has more than one', () => {
    const one = list({ cards: [makeCard({ id: wo(1) }), makeCard({ id: wo(2) })] });
    expect(one.items.map((item) => item.teamName)).toEqual([null, null]);
    const two = list({
      cards: [makeCard({ id: wo(1) }), makeCard({ id: wo(2), teamName: 'Equipe Luz' })],
    });
    expect(two.items.map((item) => item.teamName).toSorted()).toEqual([
      'Equipe Luz',
      'Equipe Obras · Centro',
    ]);
  });

  it('team header names one team or counts several', () => {
    expect(teamHeader([])).toBeNull();
    expect(teamHeader([makeCard({ id: wo(1) }), makeCard({ id: wo(2) })])).toBe(
      'Equipe Obras · Centro',
    );
    expect(
      teamHeader([makeCard({ id: wo(1) }), makeCard({ id: wo(2), teamName: 'Equipe Luz' })]),
    ).toBe('2 equipes');
    // Mesmo nome em outra prefeitura é outra equipe.
    expect(teamHeader([makeCard({ id: wo(1) }), makeCard({ id: wo(2), tenantId: TENANT_B })])).toBe(
      '2 equipes',
    );
  });
});

describe('route blocks (#13)', () => {
  const R = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ref = (position: number, total = 4) => ({ id: R, name: 'Setor Norte', position, total });

  it('groups by route in position order; next skips done and impeded; standalone stays apart', () => {
    const cards = [
      makeCard({ id: wo(1), route: ref(3), location: north(10) }),
      makeCard({ id: wo(2), route: ref(1), status: 'awaiting_review' }),
      makeCard({ id: wo(3), route: ref(2), status: 'impeded' }),
      makeCard({ id: wo(4), route: ref(4) }),
      makeCard({ id: wo(5), route: null }),
      // Servidor antigo: sem o campo, fica avulsa.
      makeCard({ id: wo(6) }),
    ];
    const result = list({ cards });
    expect(result.entries.map((e) => e.key)).toEqual([`route:${R}`, wo(5), wo(6)]);
    const block = result.entries[0]!;
    if (block.kind !== 'route') throw new Error('route');
    expect(block.route.stops.map((s) => [s.id, s.position, s.isNext])).toEqual([
      [wo(2), 1, false],
      [wo(3), 2, false],
      [wo(1), 3, true],
      [wo(4), 4, false],
    ]);
    expect(block.route.progress).toBe('1 de 4 feita');
    expect(block.route.legs).toHaveLength(1);
    expect(block.route.legs[0]!.label).toBe('Abrir trajeto no Google Maps');
    expect(block.route.wazeUrl).toBe(
      `https://waze.com/ul?ll=${north(10).lat},${north(10).lng}&navigate=yes`,
    );
    // O mapa e a contagem seguem com todas.
    expect(result.items).toHaveLength(6);
  });

  it('above 10 pending, offers one Google Maps leg per 10', () => {
    const cards = Array.from({ length: 12 }, (_, i) =>
      makeCard({ id: wo(i + 1), route: ref(i + 1, 12), location: north(100 * (i + 1)) }),
    );
    const block = list({ cards }).entries[0]!;
    if (block.kind !== 'route') throw new Error('route');
    expect(block.route.legs.map((leg) => leg.label)).toEqual([
      'Google Maps: paradas 1 a 10',
      'Google Maps: paradas 11 a 12',
    ]);
    // O segundo trecho parte da 10ª parada.
    expect(block.route.legs[1]!.url).toContain(
      `origin=${encodeURIComponent(`${north(1000).lat},${north(1000).lng}`)}`,
    );
  });

  it('progress uses the server total; the queue moves next, progress and links offline', () => {
    const cards = [
      makeCard({ id: wo(1), route: ref(2, 5), location: north(10) }),
      makeCard({ id: wo(2), route: ref(3, 5), location: north(20) }),
    ];
    // Duas já concluídas não chegam ao agente: o total do servidor as conta.
    const before = list({ cards }).entries[0]!;
    if (before.kind !== 'route') throw new Error('route');
    expect(before.route.progress).toBe('3 de 5 feitas');
    const queued = makeItem({
      workOrderId: wo(1),
      action: 'complete',
      occurredAt: NOW.toISOString(),
    });
    const after = list({ cards, queue: [queued] }).entries[0]!;
    if (after.kind !== 'route') throw new Error('route');
    expect(after.route.stops.map((s) => s.isNext)).toEqual([false, true]);
    expect(after.route.progress).toBe('4 de 5 feitas');
    expect(after.route.wazeUrl).toContain(`${north(20).lat},${north(20).lng}`);
  });

  it('with nothing pending, no navigation buttons', () => {
    const cards = [makeCard({ id: wo(1), route: ref(1, 1), status: 'awaiting_review' })];
    const block = list({ cards }).entries[0]!;
    if (block.kind !== 'route') throw new Error('route');
    expect(block.route.legs).toEqual([]);
    expect(block.route.wazeUrl).toBeNull();
    expect(block.route.progress).toBe('1 de 1 feita');
  });
});

describe('routeStopLabel', () => {
  it('marks the next stop', () => {
    expect(routeStopLabel({ position: 2, isNext: true })).toBe('Parada 2 · Próxima');
    expect(routeStopLabel({ position: 3, isNext: false })).toBe('Parada 3');
    expect(routeStopSpoken({ position: 2, isNext: true })).toBe('Parada 2, próxima');
  });
});

describe('staleBanner (audit F9)', () => {
  const now = new Date('2026-12-29T12:00:00.000Z');
  it('com rede e atualização falha, diz de quando é a lista', () => {
    const tenMinAgo = now.getTime() - 10 * 60_000;
    expect(staleBanner(true, true, tenMinAgo, now)).toBe(
      'Não foi possível atualizar · última atualização há 10 min',
    );
    expect(staleBanner(true, true, null, now)).toBe('Não foi possível atualizar as atividades');
  });

  it('some sem falha ou sem rede (lá vale a faixa de sem conexão)', () => {
    expect(staleBanner(false, true, 1, now)).toBeNull();
    expect(staleBanner(true, false, 1, now)).toBeNull();
  });
});
