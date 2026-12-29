import type { RequestCard } from '@alocidadao/shared';
import { describe, expect, it, vi } from 'vitest';

// O lucide-react-native puxa o react-native, que não roda no Node: cada ícone vira o próprio nome.
vi.mock('lucide-react-native', () => {
  // Cada ícone vira o próprio nome, qualquer que seja (a lista fixa do catálogo tem dezenas).
  const icons = new Proxy({} as Record<string, string>, {
    get: (_target, name) => (name === 'then' ? undefined : String(name)),
    has: () => true,
  });
  return icons;
});

const {
  toCardModel,
  toQueuedCardModel,
  rejectionReason,
  toQueuedRequests,
  settledSentRequests,
  cardPlace,
  emptyListTexts,
  UNKNOWN_PLACE,
} = await import('./requests-view');
const { makeItem, makeRequestItem } = await import('../offline/test-helpers');

// 2026-10-23 08:12 em São Paulo (UTC−3).
const NOW = new Date('2026-10-23T14:00:00.000Z');

const card = (over: Partial<RequestCard> = {}): RequestCard => ({
  id: '7d0c6a3e-8f43-4c1e-9a55-2b4f0f6d1a10',
  protocol: '2026-000123',
  status: 'open',
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  address: 'Rua das Flores, 120',
  createdAt: '2026-10-23T11:12:00.000Z',
  statusChangedAt: '2026-10-23T11:12:00.000Z',
  ...over,
});

describe('requests view', () => {
  it('awaiting confirmation needs action and links to detail', () => {
    const model = toCardModel(card({ status: 'awaiting_confirmation' }), NOW);
    expect(model.needsAction).toBe(true);
    expect(model.href).toBe('/(app)/solicitacao/7d0c6a3e-8f43-4c1e-9a55-2b4f0f6d1a10');
    expect(model.badge.label).toBe('Aguardando sua confirmação');
    expect(model.title).toBe('Buraco na via');
    expect(model.place).toEqual({ label: 'Rua das Flores, 120', known: true });

    for (const status of ['open', 'in_progress', 'completed', 'cancelled', 'rejected'] as const) {
      expect(toCardModel(card({ status }), NOW).needsAction).toBe(false);
    }
  });

  it('request of a tenant that left the service loses the highlight and says so', () => {
    const ended = toCardModel(card({ status: 'awaiting_confirmation', serviceEnded: true }), NOW);
    expect(ended.needsAction).toBe(false);
    expect(ended.meta).toBe('Hoje, 08:12 · Prefeitura fora do Alô Cidadão');
    // Já encerrada: aparece como sempre.
    expect(toCardModel(card({ status: 'completed', serviceEnded: true }), NOW).meta).toBe(
      'Hoje, 08:12',
    );
  });

  it('meta is the short date of the last change; the protocol stays on the detail', () => {
    expect(toCardModel(card(), NOW).meta).toBe('Hoje, 08:12');
    // A lista vem pela última mudança: a data mostrada é a dela, não a da abertura (M10).
    expect(
      toCardModel(
        card({
          createdAt: '2026-10-10T13:00:00.000Z',
          statusChangedAt: '2026-10-18T13:00:00.000Z',
        }),
        NOW,
      ).meta,
    ).toBe('18 out');
  });

  it('empty list text depends on the filter', () => {
    expect(emptyListTexts('all').title).toBe('Nenhuma solicitação ainda');
    expect(emptyListTexts('active').title).toBe('Nada em andamento');
    expect(emptyListTexts('done').title).toBe('Nenhuma concluída por enquanto');
    // Só "Todas" manda tocar em Nova: num filtro, o cidadão pode ter outras solicitações.
    expect(emptyListTexts('done').body).not.toContain('Nova');
    expect(emptyListTexts('active').body).not.toContain('Nova');
  });

  it('place is always present: the address, or the unnamed point', () => {
    expect(toCardModel(card({ address: null }), NOW).place).toEqual({
      label: UNKNOWN_PLACE,
      known: false,
    });
    expect(cardPlace('   ')).toEqual({ label: UNKNOWN_PLACE, known: false });
    expect(cardPlace(' Rua Ipê, 33 ')).toEqual({ label: 'Rua Ipê, 33', known: true });
  });

  it('queued request shows waiting badge; rejected shows reason', () => {
    const queued = toQueuedCardModel(
      {
        id: 'q-1',
        categoryName: 'Iluminação',
        icon: 'lightbulb',
        iconGroup: 'infrastructure',
        address: null,
        createdAt: '2026-10-23T11:12:00.000Z',
        rejection: null,
      },
      NOW,
    );
    expect(queued.badge).toEqual({
      label: 'Aguardando internet',
      icon: 'WifiOff',
      bg: 'warningSoft',
      fg: 'warning',
    });
    expect(queued.meta).toBe('Hoje, 08:12');
    expect(queued.place).toEqual({ label: UNKNOWN_PLACE, known: false });
    expect(queued.rejectionReason).toBeNull();
    expect(queued.canRemove).toBe(false);

    const rejected = toQueuedCardModel(
      {
        id: 'q-2',
        categoryName: 'Iluminação',
        icon: 'lightbulb',
        iconGroup: 'infrastructure',
        address: 'Av. Brasil, 1450',
        createdAt: '2026-10-23T11:12:00.000Z',
        rejection: {
          code: 'municipality_not_served',
          municipality: { name: 'Campinas', state: 'SP' },
        },
      },
      NOW,
    );
    expect(rejected.badge.label).toBe('Não enviada');
    expect(rejected.rejectionReason).toBe('Campinas ainda não usa o Alô Cidadão');
    expect(rejected.canRemove).toBe(true);

    expect(rejectionReason({ code: 'municipality_not_served', municipality: null })).toBe(
      'Sua cidade ainda não usa o Alô Cidadão',
    );
    expect(rejectionReason({ code: 'category_unavailable' })).toBe(
      'Este tipo de solicitação não está disponível nesta cidade.',
    );
  });

  it('recusa por perguntas que mudaram pede para registrar de novo', () => {
    expect(rejectionReason({ code: 'form_changed' })).toBe(
      'O formulário deste tipo mudou. Registre a solicitação de novo.',
    );
    expect(rejectionReason({ code: 'app_outdated' })).toBe(
      'Atualize o app e registre a solicitação de novo.',
    );
  });

  it('a request that failed for another reason can be removed', () => {
    expect(rejectionReason({ code: 'send_failed' })).toBe(
      'Não foi possível enviar esta solicitação.',
    );
  });

  it('maps the queue to queued requests, newest first', () => {
    const items = [
      makeItem({ id: 'action', createdAt: 5 }),
      makeRequestItem({ id: 'old', createdAt: 1_000 }),
      makeRequestItem({
        id: 'refused',
        createdAt: 2_000,
        status: 'rejected',
        rejection: {
          code: 'municipality_not_served',
          municipality: { ibgeCode: '3509502', name: 'Campinas', state: 'SP' },
        },
      }),
      makeRequestItem({ id: 'failed', createdAt: 3_000, status: 'failed', lastError: 'x' }),
      makeRequestItem({ id: 'sent', createdAt: 4_000, status: 'done' }),
      makeRequestItem({ id: 'new', createdAt: 5_000, status: 'sending' }),
    ];
    const queued = toQueuedRequests(items);
    expect(queued.map((q) => q.id)).toEqual(['new', 'failed', 'refused', 'old']);
    expect(queued[3]).toEqual({
      id: 'old',
      categoryName: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      address: 'Rua das Flores, 120',
      createdAt: new Date(1_000).toISOString(),
      rejection: null,
    });
    expect(queued[1]?.rejection).toEqual({ code: 'send_failed' });
    expect(queued[2]?.rejection).toEqual({
      code: 'municipality_not_served',
      municipality: { name: 'Campinas', state: 'SP' },
    });
  });

  it('as recusas do catálogo de atividades viram motivo próprio na fila', () => {
    const refused = (id: string, code: string) =>
      makeRequestItem({ id, createdAt: 1_000, status: 'rejected', rejection: { code } });
    const byId = new Map(
      toQueuedRequests([
        refused('old-app', 'problem_required'),
        refused('form', 'form_invalid'),
        refused('problem', 'problem_invalid'),
        refused('anon', 'anonymous_not_allowed'),
        refused('link', 'activity_link_only'),
      ]).map((q) => [q.id, q.rejection]),
    );
    expect(byId.get('old-app')).toEqual({ code: 'app_outdated' });
    expect(byId.get('form')).toEqual({ code: 'form_changed' });
    expect(byId.get('problem')).toEqual({ code: 'form_changed' });
    expect(byId.get('anon')).toEqual({ code: 'form_changed' });
    expect(byId.get('link')).toEqual({ code: 'category_unavailable' });
  });

  it('keeps a sent request on screen until the server list brings it', () => {
    const waiting = makeRequestItem({ id: 'waiting', createdAt: 1_000 });
    const sent = {
      item: makeRequestItem({ id: 'sent', createdAt: 2_000, status: 'done' }),
      requestId: 'server-sent',
    };
    // A fila já tirou o item enviado: ele continua no topo, esperando a lista do servidor.
    expect(toQueuedRequests([waiting], [sent], null).map((q) => q.id)).toEqual(['sent', 'waiting']);
    expect(toQueuedRequests([waiting], [sent], null)[0]?.rejection).toBeNull();
    expect(toQueuedRequests([waiting], [sent], new Set(['other'])).map((q) => q.id)).toEqual([
      'sent',
      'waiting',
    ]);
    // A lista do servidor trouxe a solicitação: o cartão dela substitui o da fila.
    expect(toQueuedRequests([waiting], [sent], new Set(['server-sent'])).map((q) => q.id)).toEqual([
      'waiting',
    ]);
    // O mesmo item ainda na fila não aparece duas vezes.
    expect(toQueuedRequests([sent.item], [sent], null).map((q) => q.id)).toEqual(['sent']);
  });

  it('lists the sent requests the server list already brings', () => {
    const sent = [
      { item: makeRequestItem({ id: 'a', status: 'done' }), requestId: 'server-a' },
      { item: makeRequestItem({ id: 'b', status: 'done' }), requestId: 'server-b' },
    ];
    expect(settledSentRequests(sent, [card({ id: 'server-b' }), card({ id: 'x' })])).toEqual([
      'server-b',
    ]);
    expect(settledSentRequests(sent, [])).toEqual([]);
  });

  it('falha que pode passar tem "Tentar de novo" e "Remover" (audit F8)', () => {
    const [queued] = toQueuedRequests([
      makeRequestItem({ id: 'r', status: 'failed', retryable: true, lastError: 'http_500' }),
    ]);
    expect(queued?.rejection).toEqual({ code: 'send_retryable' });
    const model = toQueuedCardModel(queued!, NOW);
    expect(model).toMatchObject({ canRetry: true, canRemove: true });
    expect(model.rejectionReason).toBe(
      'Não foi possível enviar agora. Tente de novo em alguns minutos.',
    );

    const [final] = toQueuedRequests([makeRequestItem({ id: 'f', status: 'failed' })]);
    expect(toQueuedCardModel(final!, NOW)).toMatchObject({ canRetry: false, canRemove: true });
  });
});
