import { ApiError } from '@alocidadao/api-client';
import type { OccurrenceDetail, PanelContext, TriageRow } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect } from 'react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { SelectionMapProps } from '../map/SelectionMap';
import { UNDO_WINDOW_MS } from '../occurrence/use-occurrence-actions';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { TriagePage } from './TriagePage';

// Roteiros na Triagem (#13, task 5.0). O mapa (MapLibre) não roda no jsdom: um substituto mostra
// cada ponto como botão, com a área e os visíveis.

vi.mock('../api', () => ({
  api: {
    panelTriage: vi.fn(),
    panelOccurrence: vi.fn(),
    panelTeams: vi.fn(),
    panelCreateRoute: vi.fn(),
    panelTriageNearby: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
  },
}));

vi.mock('../map/SelectionMap', () => ({
  SelectionMap: (props: SelectionMapProps) => {
    const { points, onVisibleChange } = props;
    const ids = points.map((point) => point.id).join(',');
    // Como o mapa real (no `moveend`): avisa os visíveis só quando os pontos mudam.
    useEffect(() => {
      onVisibleChange?.(ids === '' ? [] : ids.split(','));
      // oxlint-disable-next-line react-hooks/exhaustive-deps -- `ids` resume `points`
    }, [ids]);
    return (
      <div role="region" aria-label={props.label}>
        {points.map((point) => (
          <button key={point.id} type="button" onClick={() => props.onToggle?.(point.id)}>
            {`ponto ${point.id.slice(0, 4)} ${props.selectedIds.has(point.id) ? 'marcado' : 'livre'}`}
            {props.order?.includes(point.id) ? ` nº ${props.order.indexOf(point.id) + 1}` : ''}
          </button>
        ))}
        <button type="button" onClick={() => props.onSelectArea?.(points.map((p) => p.id))}>
          arrastar área
        </button>
      </div>
    );
  },
}));

const panelTriage = vi.mocked(api.panelTriage);
const panelOccurrence = vi.mocked(api.panelOccurrence);
const panelTeams = vi.mocked(api.panelTeams);
const panelCreateRoute = vi.mocked(api.panelCreateRoute);
const panelTriageNearby = vi.mocked(api.panelTriageNearby);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const obrasId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const teamId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const holeId = '22222222-2222-4222-8222-222222222222';
const drainId = '33333333-3333-4333-8333-333333333333';
const sidewalkId = '99999999-9999-4999-8999-999999999999';
const lightId = '11111111-1111-4111-8111-111111111111';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

const row = (
  occurrenceId: string,
  protocol: string,
  lng: number,
  extra: Partial<TriageRow> = {},
): TriageRow => ({
  occurrenceId,
  protocol,
  categoryName: 'Buraco na via',
  categoryId: '44444444-4444-4444-8444-444444444444',
  icon: 'construction',
  iconGroup: 'infrastructure',
  address: `Rua ${protocol}`,
  location: { lat: -16.68, lng },
  departmentId: obrasId,
  departmentName: 'Obras',
  requestCount: 1,
  hasRisk: false,
  suggestionCount: 0,
  statusSince: new Date(Date.now() - 3_600_000).toISOString(),
  openedAt: new Date(Date.now() - 3_600_000).toISOString(),
  dueAt: null,
  contestedAt: null,
  ...extra,
});

// De oeste para leste: calçada, bueiro, buraco.
const rows: TriageRow[] = [
  row(holeId, '2026-000123', -49.25),
  row(drainId, '2026-000124', -49.27),
  row(sidewalkId, '2026-000130', -49.29),
  row(lightId, '2026-000088', -49.26, {
    categoryName: 'Iluminação',
    departmentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    departmentName: 'Iluminação',
  }),
];

function detail(): OccurrenceDetail {
  return {
    publication: null,
    id: holeId,
    status: 'triage',
    statusSince: rows[0]!.statusSince,
    category: {
      id: rows[0]!.categoryId,
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 15,
      defaultDeadlineDays: 5,
      departmentId: obrasId,
      departmentName: 'Obras',
    },
    address: 'Rua 2026-000123',
    location: rows[0]!.location,
    requestCount: 1,
    requests: [],
    cancelledRequests: [],
    fieldReports: [],
    suggestions: [],
    activeWorkOrder: null,
  };
}

function renderPage(path = '/triagem') {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <PanelValueContext.Provider value={{ tenantId, context, counts: undefined, support: null }}>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <TriagePage />
            </MemoryRouter>
          </ToastProvider>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  panelTriage.mockResolvedValue({ total: rows.length, items: rows });
  panelOccurrence.mockResolvedValue(detail());
  panelTeams.mockResolvedValue({
    suggestedTeamId: teamId,
    defaultDueDate: '2099-01-10',
    departmentName: 'Obras',
    items: [
      {
        id: teamId,
        name: 'Equipe Centro',
        activeAgentCount: 2,
        openWorkOrderCount: 1,
        baseDistanceM: null,
      },
    ],
  });
});

afterEach(() => {
  vi.useRealTimers();
});

const bar = () => screen.getByRole('region', { name: 'Seleção' });

async function selectObras(user: ReturnType<typeof userEvent.setup>, ids = [holeId, sidewalkId]) {
  const protocols = rows.filter((r) => ids.includes(r.occurrenceId)).map((r) => r.protocol);
  for (const protocol of protocols) {
    await user.click(await screen.findByRole('checkbox', { name: `Selecionar ${protocol}` }));
  }
}

describe('roteiro na Triagem', () => {
  it('a barra diz por que a seleção ainda não vira roteiro', async () => {
    const user = renderPage();
    await selectObras(user, [holeId]);
    const create = within(bar()).getByRole('button', { name: 'Criar roteiro' });
    expect(create).toBeDisabled();
    expect(create).toHaveAccessibleDescription(
      'Para criar um roteiro, selecione pelo menos 2 ocorrências.',
    );
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000088' }));
    expect(
      within(bar()).getByRole('button', { name: 'Criar roteiro' }),
    ).toHaveAccessibleDescription(/secretaria só/);
    // O mesmo motivo trava o Atribuir em lote: uma frase só, lida pelos dois botões.
    expect(
      within(bar()).getByRole('button', { name: 'Atribuir as 2 selecionadas' }),
    ).toHaveAccessibleDescription(/Atribuir em lote e criar roteiro/);
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000088' }));
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000130' }));
    expect(within(bar()).getByRole('button', { name: 'Criar roteiro' })).toBeEnabled();
  });

  it('no mapa, a seleção é a mesma da lista: clique, área e visíveis', async () => {
    const user = renderPage('/triagem?vista=mapa');
    const map = await screen.findByRole('region', { name: 'Mapa da Triagem' });
    await user.click(within(map).getByRole('button', { name: /^ponto 2222 livre/ }));
    expect(within(bar()).getByText('1 selecionada')).toBeInTheDocument();
    // A lista (escondida) marca o mesmo relato.
    expect(
      screen.getByRole('checkbox', { name: 'Selecionar 2026-000123', hidden: true }),
    ).toBeChecked();
    await user.click(within(map).getByRole('button', { name: /^ponto 2222 marcado/ }));
    expect(screen.queryByRole('region', { name: 'Seleção' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Selecionar os visíveis (4)' }));
    expect(within(bar()).getByText('4 selecionadas')).toBeInTheDocument();
    expect(screen.getByText('4 ocorrências entraram na seleção.')).toBeInTheDocument();
    // Voltar à lista mantém a seleção.
    await user.click(screen.getByRole('button', { name: 'Lista' }));
    expect(screen.getByRole('checkbox', { name: 'Selecionar 2026-000088' })).toBeChecked();
  });

  it('as paradas com risco levam o selo, só elas', async () => {
    const withRisk = rows.map((item) =>
      item.occurrenceId === drainId ? { ...item, hasRisk: true } : item,
    );
    panelTriage.mockResolvedValue({ total: withRisk.length, items: withRisk });
    const user = renderPage();
    await selectObras(user, [holeId, drainId]);
    await user.click(within(bar()).getByRole('button', { name: 'Criar roteiro' }));
    const dialog = await screen.findByRole('dialog', { name: 'Criar roteiro com 2 ocorrências' });
    const list = within(dialog).getByRole('list', { name: 'Ordem de visita' });
    const drain = within(list)
      .getAllByRole('listitem')
      .find((item) => item.textContent?.includes('2026-000124'))!;
    expect(within(drain).getByText('Risco')).toBeInTheDocument();
    expect(within(list).getAllByText('Risco')).toHaveLength(1);
    // Como no Atribuir, a equipe sugerida já vem marcada e o rodapé diz o efeito com ela (J10).
    expect(within(dialog).getByRole('radio', { name: /Equipe Centro/ })).toBeChecked();
    expect(
      within(dialog).getByText(
        'Equipe Centro recebe as 2 paradas como um roteiro, com um aviso só.',
      ),
    ).toBeInTheDocument();
  });

  it('cria o roteiro na ordem ajustada, depois do Desfazer', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panelCreateRoute.mockResolvedValue({
      routeId: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      workOrderIds: [],
    });
    const user = renderPage();
    await selectObras(user, [holeId, drainId, sidewalkId]);
    await user.click(within(bar()).getByRole('button', { name: 'Criar roteiro' }));
    const dialog = await screen.findByRole('dialog', { name: 'Criar roteiro com 3 ocorrências' });

    // Ordem sugerida: da mais a oeste para leste.
    const stops = () =>
      within(within(dialog).getByRole('list', { name: 'Ordem de visita' }))
        .getAllByRole('listitem')
        .map((item) => item.querySelector('strong')?.textContent);
    expect(stops()).toEqual([
      'Buraco na via · 2026-000130',
      'Buraco na via · 2026-000124',
      'Buraco na via · 2026-000123',
    ]);
    await user.click(within(dialog).getByRole('button', { name: 'Descer 2026-000130 (parada 1)' }));
    expect(stops()[0]).toBe('Buraco na via · 2026-000124');
    expect(within(dialog).getByText('2026-000130 agora é a parada 2.')).toBeInTheDocument();
    expect(
      within(dialog).getByRole('button', { name: /ponto 9999 marcado nº 2/ }),
    ).toBeInTheDocument();

    const name = within(dialog).getByRole('textbox', { name: 'Nome do roteiro' });
    expect((name as HTMLInputElement).value).toMatch(/^Buraco na via · /);
    await user.clear(name);
    await user.type(name, 'Setor Oeste');
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar roteiro' }));

    expect(
      screen.getByText('Criando o roteiro Setor Oeste para a Equipe Centro.'),
    ).toBeInTheDocument();
    expect(panelCreateRoute).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(panelCreateRoute).toHaveBeenCalledWith(tenantId, {
      name: 'Setor Oeste',
      teamId,
      dueDate: '2099-01-10',
      instructions: null,
      stops: [drainId, sidewalkId, holeId],
    });
    expect(
      await screen.findByText('Roteiro Setor Oeste criado com 3 paradas para a Equipe Centro.'),
    ).toBeInTheDocument();
  });

  it('Desfazer não envia e devolve a seleção', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = renderPage();
    await selectObras(user);
    await user.click(within(bar()).getByRole('button', { name: 'Criar roteiro' }));
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar roteiro' }));
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(panelCreateRoute).not.toHaveBeenCalled();
    expect(within(bar()).getByText('2 selecionadas')).toBeInTheDocument();
  });

  it('409: o diálogo volta com os relatos que mudaram e deixa tirá-los', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panelCreateRoute.mockRejectedValueOnce(
      new ApiError(409, {
        code: 'route_stops_unavailable',
        unavailable: [{ occurrenceId: holeId, code: 'occurrence_unavailable' }],
      }),
    );
    const user = renderPage();
    await selectObras(user, [holeId, drainId, sidewalkId]);
    await user.click(within(bar()).getByRole('button', { name: 'Criar roteiro' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar roteiro' }));
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));

    dialog = await screen.findByRole('dialog', { name: 'Criar roteiro com 3 ocorrências' });
    const alert = within(dialog).getByRole('alert');
    expect(within(alert).getByText('2026-000123')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Criar roteiro' })).toBeDisabled();
    await user.click(within(alert).getByRole('button', { name: 'Tirar esta e continuar' }));
    dialog = screen.getByRole('dialog', { name: 'Criar roteiro com 2 ocorrências' });
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    // A equipe escolhida continua.
    expect(within(dialog).getByRole('button', { name: 'Criar roteiro' })).toBeEnabled();
  });

  it('409: a lista dos que mudaram fica mesmo depois que eles saem da fila', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panelCreateRoute.mockRejectedValueOnce(
      new ApiError(409, {
        code: 'route_stops_unavailable',
        unavailable: [{ occurrenceId: holeId, code: 'occurrence_unavailable' }],
      }),
    );
    const user = renderPage();
    await selectObras(user, [holeId, drainId, sidewalkId]);
    await user.click(within(bar()).getByRole('button', { name: 'Criar roteiro' }));
    let dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar roteiro' }));
    // Outra pessoa atribuiu o buraco: a fila refeita não o traz mais.
    const left = rows.filter((item) => item.occurrenceId !== holeId);
    panelTriage.mockResolvedValue({ total: left.length, items: left });
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));

    dialog = await screen.findByRole('dialog', { name: 'Criar roteiro com 2 ocorrências' });
    const alert = within(dialog).getByRole('alert');
    expect(within(alert).getByText('2026-000123')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Criar roteiro' })).toBeDisabled();
    await user.click(within(alert).getByRole('button', { name: 'Tirar esta e continuar' }));
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Criar roteiro' })).toBeEnabled();
  });

  it('"Selecionar próximos" na gaveta soma o relato e os vizinhos à seleção', async () => {
    panelTriageNearby.mockResolvedValue({
      items: [
        { ...rows[0]!, distanceM: 0 },
        { ...rows[1]!, distanceM: 180 },
      ],
    });
    const user = renderPage(`/triagem?ocorrencia=${holeId}`);
    await user.selectOptions(await screen.findByRole('combobox', { name: /a até/ }), '1000');
    await user.click(screen.getByRole('button', { name: 'Selecionar próximos' }));
    expect(panelTriageNearby).toHaveBeenCalledWith(tenantId, {
      occurrenceId: holeId,
      radius: 1000,
    });
    expect(await within(bar()).findByText('2 selecionadas')).toBeInTheDocument();
    expect(
      screen.getByText('1 ocorrência próxima encontrada. 2 entraram na seleção.'),
    ).toBeInTheDocument();
  });

  it('na ponta, Subir fica focável e não faz nada; com 1 relato, o roteiro não sai', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panelCreateRoute.mockRejectedValueOnce(
      new ApiError(409, {
        code: 'route_stops_unavailable',
        unavailable: [
          { occurrenceId: holeId, code: 'occurrence_unavailable' },
          { occurrenceId: drainId, code: 'occurrence_unavailable' },
        ],
      }),
    );
    const user = renderPage();
    await selectObras(user, [holeId, drainId, sidewalkId]);
    await user.click(within(bar()).getByRole('button', { name: 'Criar roteiro' }));
    let dialog = await screen.findByRole('dialog');
    const up = within(dialog).getByRole('button', { name: 'Subir 2026-000130 (parada 1)' });
    expect(up).toHaveAttribute('aria-disabled', 'true');
    up.focus();
    await user.keyboard('{Enter}');
    expect(up).toHaveFocus();
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Criar roteiro' }));
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(
      await screen.findByText(
        'O roteiro não foi criado: 2 ocorrências mudaram de situação. Confira na Triagem.',
      ),
    ).toBeInTheDocument();
    dialog = await screen.findByRole('dialog', { name: 'Criar roteiro com 3 ocorrências' });
    await user.click(within(dialog).getByRole('button', { name: 'Tirar estas e continuar' }));
    dialog = screen.getByRole('dialog', { name: 'Criar roteiro com 1 ocorrência' });
    const create = within(dialog).getByRole('button', { name: 'Criar roteiro' });
    expect(create).toBeDisabled();
    expect(create).toHaveAccessibleDescription(/pelo menos 2/);
  });
});
