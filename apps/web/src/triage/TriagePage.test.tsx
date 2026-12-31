import { ApiError } from '@alocidadao/api-client';
import type { OccurrenceDetail, PanelContext, TriageRow } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { UNDO_WINDOW_MS } from '../occurrence/use-occurrence-actions';
import { TriagePage } from './TriagePage';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({
  api: {
    panelTriage: vi.fn(),
    panelOccurrence: vi.fn(),
    panelMerge: vi.fn(),
    panelTeams: vi.fn(),
    panelAssign: vi.fn(),
  },
}));

const panelTriage = vi.mocked(api.panelTriage);
const panelOccurrence = vi.mocked(api.panelOccurrence);
const panelMerge = vi.mocked(api.panelMerge);
const panelTeams = vi.mocked(api.panelTeams);
const panelAssign = vi.mocked(api.panelAssign);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
/** A ordem padrão vai sempre para a API (#49). */
const OPENED_DESC = { sort: 'opened', order: 'desc' };
const lightId = '11111111-1111-4111-8111-111111111111';
const holeId = '22222222-2222-4222-8222-222222222222';
const holesCategory = '44444444-4444-4444-8444-444444444444';
const busyHoleId = '77777777-7777-4777-8777-777777777777';
const sidewalkId = '99999999-9999-4999-8999-999999999999';
const obrasId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const teamId = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 - 60_000).toISOString();

const rows: TriageRow[] = [
  {
    occurrenceId: lightId,
    protocol: '2026-000088',
    categoryName: 'Iluminação',
    categoryId: '66666666-6666-4666-8666-666666666666',
    icon: 'lightbulb',
    iconGroup: 'infrastructure',
    address: 'Av. Brasil, 1450',
    location: { lat: -16.6799, lng: -49.255 },
    departmentId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    departmentName: 'Iluminação',
    requestCount: 1,
    hasRisk: false,
    suggestionCount: 0,
    statusSince: hoursAgo(80),
    openedAt: hoursAgo(80),
    // Prazo da etapa vencido há 10 dias: faixa vermelha.
    dueAt: hoursAgo(240),
    contestedAt: null,
  },
  {
    occurrenceId: holeId,
    protocol: '2026-000123',
    categoryName: 'Buraco na via',
    categoryId: holesCategory,
    icon: 'construction',
    iconGroup: 'infrastructure',
    address: 'Rua das Flores, 120',
    location: { lat: -16.6805, lng: -49.2541 },
    departmentId: obrasId,
    departmentName: 'Obras',
    requestCount: 6,
    hasRisk: false,
    suggestionCount: 2,
    statusSince: hoursAgo(5),
    openedAt: hoursAgo(5),
    dueAt: new Date(Date.now() + 30 * 3_600_000).toISOString(),
    contestedAt: null,
  },
  {
    occurrenceId: sidewalkId,
    protocol: '2026-000130',
    categoryName: 'Calçada',
    categoryId: '88888888-8888-4888-8888-888888888888',
    icon: 'footprints',
    iconGroup: 'infrastructure',
    address: 'Rua 7, 30',
    location: { lat: -16.7012, lng: -49.2803 },
    departmentId: obrasId,
    departmentName: 'Obras',
    requestCount: 1,
    hasRisk: false,
    suggestionCount: 0,
    statusSince: hoursAgo(2),
    openedAt: hoursAgo(2),
    dueAt: null,
    contestedAt: null,
  },
];

function occurrenceDetail(): OccurrenceDetail {
  return {
    publication: null,
    id: holeId,
    status: 'triage',
    statusSince: hoursAgo(5),
    category: {
      id: holesCategory,
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 15,
      defaultDeadlineDays: 5,
      departmentId: '55555555-5555-4555-8555-555555555555',
      departmentName: 'Obras',
    },
    address: 'Rua das Flores, 120',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 1,
    requests: [
      {
        id: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
        protocol: '2026-000123',
        description: 'Buraco grande',
        createdAt: '2026-10-20T15:00:00.000Z',
        distanceM: 0,
        photoUrl: null,
        problem: null,
        answers: [],
        anonymous: false,
        hasRisk: false,
      },
    ],
    cancelledRequests: [],
    fieldReports: [],
    suggestions: [],
    activeWorkOrder: null,
  };
}

function Location() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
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
              <Location />
            </MemoryRouter>
          </ToastProvider>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

/** Sem relato parecido em nenhuma linha: todas entram no lote (#50). */
function withoutSuggestions() {
  panelTriage.mockImplementation(async () => ({
    total: 12,
    items: rows.map((row) => ({ ...row, suggestionCount: 0 })),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  panelTriage.mockImplementation(async (_tenant, params) => {
    let items = params.onlySuggestions ? rows.filter((r) => r.suggestionCount > 0) : rows;
    if (params.categoryId) items = items.filter((r) => r.categoryId === params.categoryId);
    return { total: 12, items };
  });
  panelOccurrence.mockResolvedValue(occurrenceDetail());
});

afterEach(() => {
  vi.useRealTimers();
});

describe('triage page', () => {
  it('rows show protocol, address, reports, suggestion badge and late in danger', async () => {
    renderPage();
    await screen.findByText('2026-000088');
    const [lights, hole] = screen.getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    expect(within(lights).getByText('2026-000088')).toBeInTheDocument();
    expect(within(lights).getByText('Av. Brasil, 1450')).toBeInTheDocument();
    expect(within(lights).getByText('Atrasada há 10 dias')).toHaveAttribute('data-late', 'true');
    expect(within(lights).queryByText(/parecida/)).not.toBeInTheDocument();

    expect(within(hole).getByText('6')).toBeInTheDocument();
    // Duas vezes no DOM: na coluna (desktop) e embaixo do protocolo (tablet); o CSS mostra uma.
    // No cartão ao lado da gaveta a palavra some da vista: o texto vem em pedaços (A268).
    expect(
      within(hole).getAllByText(
        (_, el) =>
          el?.tagName === 'SPAN' && el.textContent === '+2 parecidas' && !!el.querySelector('svg'),
      ),
    ).toHaveLength(2);
    // A secretaria vai num span à parte (sai na tabela compacta, ao lado da gaveta).
    expect(within(hole).getByText('6 relatos')).toHaveTextContent('6 relatos · Obras');
    expect(within(hole).getByText(/^Vence/)).toHaveAttribute('data-late', 'false');
    expect(within(hole).getByText('Obras')).toBeInTheDocument();
    expect(
      screen.getByText(
        metaText(
          '12 ocorrências novas das suas secretarias · 1 atrasada, a mais atrasada há 10 dias',
        ),
      ),
    ).toBeInTheDocument();
  });

  it('a linha com risco mostra o selo "Risco"; as outras, não (a ordem não muda)', async () => {
    panelTriage.mockResolvedValue({
      total: 2,
      items: [rows[0]!, { ...rows[1]!, hasRisk: true }],
    });
    renderPage();
    const table = await screen.findByRole('table');
    const [, first, second] = within(table).getAllByRole('row');
    expect(within(first!).queryByText('Risco')).toBeNull();
    expect(within(second!).getByText('Risco')).toBeInTheDocument();
  });

  it('only-suggestions toggle filters through the api', async () => {
    const user = renderPage();
    await screen.findByText('2026-000088');
    expect(panelTriage).toHaveBeenCalledWith(tenantId, { onlySuggestions: false, ...OPENED_DESC });

    await user.click(screen.getByRole('button', { name: 'Só com relato parecido' }));
    expect(panelTriage).toHaveBeenCalledWith(tenantId, { onlySuggestions: true, ...OPENED_DESC });
    expect(screen.getByTestId('location')).toHaveTextContent('?sugestao=1');
    expect(await screen.findByText('2026-000123')).toBeInTheDocument();
    expect(screen.queryByText('2026-000088')).not.toBeInTheDocument();
  });

  it('ordena pelo prazo, guarda a ordem na URL e a mantém ao filtrar (#49)', async () => {
    const user = renderPage();
    const due = await screen.findByRole('button', { name: 'Ordenar por prazo' });
    expect(
      screen.getByRole('button', { name: 'Ocorrência, ordenar por abertura' }).closest('th'),
    ).toHaveAttribute('aria-sort', 'descending');
    await user.click(due);
    expect(panelTriage).toHaveBeenCalledWith(tenantId, {
      onlySuggestions: false,
      sort: 'due',
      order: 'asc',
    });
    expect(screen.getByTestId('location')).toHaveTextContent('?ordem=prazo');
    expect(due.closest('th')).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByText('Ordenado por prazo, mais próximos primeiro')).toHaveAttribute(
      'role',
      'status',
    );

    await user.selectOptions(await screen.findByLabelText('Atividade'), holesCategory);
    expect(screen.getByTestId('location')).toHaveTextContent(
      `?categoria=${holesCategory}&ordem=prazo`,
    );
  });

  it('category filter comes from the unfiltered queue and goes through the api', async () => {
    const user = renderPage();
    const select = await screen.findByLabelText('Atividade');
    await screen.findByRole('option', { name: 'Iluminação' });
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      'todas',
      'Buraco na via',
      'Calçada',
      'Iluminação',
    ]);
    await user.selectOptions(select, holesCategory);
    expect(panelTriage).toHaveBeenCalledWith(tenantId, {
      categoryId: holesCategory,
      onlySuggestions: false,
      ...OPENED_DESC,
    });
    expect(screen.getByTestId('location')).toHaveTextContent(`?categoria=${holesCategory}`);
    expect(await screen.findByText('Atividade: Buraco na via')).toBeInTheDocument();
    // A lista não encolhe com a categoria escolhida.
    expect((select as HTMLSelectElement).options).toHaveLength(4);
  });

  it('abrir leva à tela cheia da ocorrência pelo protocolo (#47)', async () => {
    const user = renderPage();
    const row = (await screen.findByText('2026-000123')).closest('tr') as HTMLElement;
    await user.click(within(row).getByRole('button', { name: /^Abrir / }));
    expect(screen.getByTestId('location')).toHaveTextContent('/relatos/2026-000123');
  });

  it('the preview drawer (J/K, ?ocorrencia=) opens beside the list and closes with Esc', async () => {
    const user = renderPage(`/triagem?ocorrencia=${holeId}`);
    const row = (await screen.findByText('2026-000123')).closest('tr') as HTMLElement;
    expect(
      await screen.findByRole('complementary', { name: 'Painel da ocorrência' }),
    ).toBeVisible();
    expect(panelOccurrence).toHaveBeenCalledWith(tenantId, holeId);
    // A gaveta fica ao lado e a lista vira cartões, para o Prazo das outras não sumir.
    expect(row.closest('table')!.parentElement!.className).toMatch(/cards/);
    expect(
      screen.getByRole('complementary', { name: 'Painel da ocorrência' }).parentElement!.className,
    ).toMatch(/beside/);

    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('complementary', { name: 'Painel da ocorrência' }),
    ).not.toBeInTheDocument();
    expect(screen.getByTestId('location')).not.toHaveTextContent('ocorrencia');
    expect(row.closest('table')!.parentElement!.className).not.toMatch(/cards/);
  });

  it('drawer opens from the url and closes with the x', async () => {
    const user = renderPage(`/triagem?ocorrencia=${holeId}`);
    expect(
      await screen.findByRole('complementary', { name: 'Painel da ocorrência' }),
    ).toBeVisible();
    // Espera o detalhe carregar: o painel troca de árvore quando ele chega.
    await screen.findByText('Buraco grande');
    await user.click(screen.getByRole('button', { name: 'Fechar painel' }));
    await waitFor(() =>
      expect(
        screen.queryByRole('complementary', { name: 'Painel da ocorrência' }),
      ).not.toBeInTheDocument(),
    );
  });

  it('empty triage shows the all-clear message', async () => {
    panelTriage.mockResolvedValue({ total: 0, items: [] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Tudo em dia' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma ocorrência nova.')).toBeInTheDocument();
  });

  it('footer shows shown of total and the shortcuts', async () => {
    renderPage();
    expect(await screen.findByText(/^Mostrando 3 de 12/)).toBeInTheDocument();
    expect(screen.getByText('J').tagName).toBe('KBD');
  });

  it('j still works with the focus on a checkbox just marked', async () => {
    withoutSuggestions();
    const user = renderPage();
    await user.click(await screen.findByRole('checkbox', { name: 'Selecionar 2026-000123' }));
    expect(screen.getByRole('checkbox', { name: 'Selecionar 2026-000123' })).toHaveFocus();
    await user.keyboard('j');
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`?ocorrencia=${lightId}`),
    );
  });

  it('j and k open the next and the previous row', async () => {
    const user = renderPage();
    await screen.findByText('Rua das Flores, 120');
    // Sem item aberto, J abre o primeiro.
    await user.keyboard('j');
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`?ocorrencia=${lightId}`),
    );
    const drawer = await screen.findByRole('complementary', { name: 'Painel da ocorrência' });
    // O foco vai para a gaveta, que vem depois da lista.
    expect(drawer.parentElement).toHaveFocus();
    await user.keyboard('j');
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`?ocorrencia=${holeId}`),
    );
    await user.keyboard('k');
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`?ocorrencia=${lightId}`),
    );
    // Esc fecha a gaveta e o foco volta para a linha aberta (não se perde no body).
    await user.keyboard('{Escape}');
    await waitFor(() =>
      expect(screen.getByTestId('location')).not.toHaveTextContent('ocorrencia='),
    );
    const lightRow = screen.getByText('Av. Brasil, 1450').closest('tr')!;
    expect(within(lightRow).getByRole('button', { name: /^Abrir / })).toHaveFocus();
  });

  it('ver no mapa links to the map', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Ver no mapa' })).toHaveAttribute(
      'href',
      '/mapa',
    );
  });

  it('merge into a suggestion with a work order opens the survivor in the drawer', async () => {
    const notFound = new ApiError(404, { code: 'occurrence_not_found' });
    let merged = false;
    panelOccurrence.mockImplementation(async (_tenant, id) => {
      if (id === busyHoleId) {
        return {
          ...occurrenceDetail(),
          id: busyHoleId,
          status: 'in_progress',
          address: 'Rua das Flores, 130',
          cancelledRequests: [],
          fieldReports: [],
          suggestions: [],
        };
      }
      if (merged) throw notFound;
      return {
        ...occurrenceDetail(),
        cancelledRequests: [],
        fieldReports: [],
        suggestions: [
          {
            occurrenceId: busyHoleId,
            protocol: '2026-000140',
            categoryName: 'Buraco na via',
            description: null,
            distanceM: 8,
            requestCount: 2,
            hasRisk: false,
            hasActiveWorkOrder: false,
            suggestedStays: false,
          },
        ],
      };
    });
    panelMerge.mockImplementation(async () => {
      merged = true;
      return { survivorId: busyHoleId };
    });
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = renderPage(`/triagem?ocorrencia=${holeId}`);
    await user.click(
      await screen.findByRole('button', { name: 'Trazer os relatos da 2026-000140 para cá' }),
    );
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));

    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`?ocorrencia=${busyHoleId}`),
    );
    const drawer = await screen.findByRole('complementary', { name: 'Painel da ocorrência' });
    expect(await within(drawer).findByText('Rua das Flores, 130')).toBeInTheDocument();
    expect(screen.getByText('Relatos juntados a esta ocorrência.')).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível concluir. Tente de novo.')).not.toBeInTheDocument();
  });

  it('link to an occurrence out of reach closes the drawer with the out-of-reach notice', async () => {
    panelOccurrence.mockRejectedValue(new ApiError(404, { code: 'occurrence_not_found' }));
    renderPage(`/triagem?ocorrencia=${holeId}`);

    await waitFor(() => expect(screen.getByTestId('location')).not.toHaveTextContent('ocorrencia'));
    expect(
      screen.queryByRole('complementary', { name: 'Painel da ocorrência' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText(
        'Esta ocorrência não está no seu alcance: pode ter sido juntada a outra ou passado para outra secretaria.',
      ),
    ).toBeInTheDocument();
  });

  it('batch assign: same station only, then assigns each after the undo window', async () => {
    withoutSuggestions();
    vi.useFakeTimers({ shouldAdvanceTime: true });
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
        {
          id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
          name: 'Equipe Norte',
          activeAgentCount: 0,
          openWorkOrderCount: 0,
          baseDistanceM: null,
        },
      ],
    });
    panelAssign.mockImplementation(async (_tenant, occurrenceId) => ({
      occurrenceId,
      workOrderId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    }));
    const user = renderPage();
    await user.click(await screen.findByRole('checkbox', { name: 'Selecionar 2026-000088' }));
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000123' }));
    // Postos diferentes: a barra diz por que não dá.
    const bar = screen.getByRole('region', { name: 'Seleção' });
    expect(within(bar).getByText(/de secretarias diferentes/)).toBeInTheDocument();
    expect(within(bar).getByRole('button', { name: 'Atribuir as 2 selecionadas' })).toBeDisabled();
    // A seleção não abre a gaveta.
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/triagem$/);
    // Saída de um clique: manter só a secretaria com mais selecionadas (empate: a primeira).
    const keep = within(bar).getByRole('button', { name: /^Manter só .+ \(1\)$/ });
    await user.click(keep);
    expect(within(bar).getByText('1 selecionada')).toBeInTheDocument();
    expect(within(bar).queryByRole('button', { name: /^Manter só/ })).toBeNull();
    // Volta a misturada: marca de novo a que saiu.
    const dropped = ['Selecionar 2026-000088', 'Selecionar 2026-000123']
      .map((name) => screen.getByRole('checkbox', { name }))
      .find((box) => !(box as HTMLInputElement).checked)!;
    await user.click(dropped);

    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000088' }));
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000130' }));
    expect(within(bar).getByText('2 selecionadas')).toBeInTheDocument();
    await user.click(within(bar).getByRole('button', { name: 'Atribuir as 2 selecionadas' }));

    const dialog = await screen.findByRole('dialog', { name: 'Atribuir 2 ocorrências' });
    // Equipe sem agente: o rodapé não promete que alguém recebe.
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Norte/ }));
    expect(
      within(dialog).getByText(
        'A Equipe Norte fica com as 2 atividades, mas elas só chegam quando um agente entrar no app; os cidadãos passam a ver "Em atendimento".',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Atribuir 2 mesmo assim' })).toBeEnabled();
    // Em lote nada vem marcado: a equipe sugerida é a da primeira ocorrência só.
    await user.click(within(dialog).getByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Atribuir 2' }));

    expect(screen.getByText('Atribuindo 2 ocorrências à Equipe Centro.')).toBeInTheDocument();
    expect(panelAssign).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    const body = { teamId, dueDate: '2099-01-10', instructions: null };
    expect(panelAssign).toHaveBeenCalledWith(tenantId, holeId, body);
    expect(panelAssign).toHaveBeenCalledWith(tenantId, sidewalkId, body);
    expect(
      await screen.findByText('2 ocorrências atribuídas à Equipe Centro.'),
    ).toBeInTheDocument();
  });

  it('batch undo sends nothing and brings the selection back', async () => {
    withoutSuggestions();
    panelTeams.mockResolvedValue({
      suggestedTeamId: null,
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
    const user = renderPage();
    await user.click(await screen.findByRole('checkbox', { name: 'Selecionar 2026-000123' }));
    await user.click(screen.getByRole('button', { name: 'Atribuir a selecionada' }));
    const dialog = await screen.findByRole('dialog', { name: 'Atribuir 1 ocorrência' });
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Atribuir 1' }));
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(screen.getByText('Nada foi atribuído. A seleção voltou.')).toBeInTheDocument();
    expect(panelAssign).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: 'Selecionar 2026-000123' })).toBeChecked();
  });

  it('linha com relato parecido não entra no lote; "Selecionar todos" a ignora (#50)', async () => {
    const user = renderPage();
    const similar = await screen.findByRole('checkbox', {
      name: 'Selecionar 2026-000123: decida sobre o relato parecido antes',
    });
    expect(similar).toBeDisabled();
    expect(similar.closest('label')).toHaveAttribute(
      'title',
      'Decida sobre o relato parecido antes',
    );
    await user.click(screen.getByRole('checkbox', { name: /^Selecionar todas/ }));
    expect(similar).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Selecionar 2026-000088' })).toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Selecionar 2026-000130' })).toBeChecked();
    const bar = screen.getByRole('region', { name: 'Seleção' });
    expect(within(bar).getByText('2 selecionadas')).toBeInTheDocument();
  });

  it('relato parecido que surgiu depois da seleção: o lote diz qual ficou na triagem (#50)', async () => {
    withoutSuggestions();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panelTeams.mockResolvedValue({
      suggestedTeamId: null,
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
    panelAssign.mockImplementation(async (_tenant, id) => {
      if (id === holeId) throw new ApiError(409, { code: 'merge_suggestion_pending' });
      return { occurrenceId: id, workOrderId: 'ffffffff-ffff-4fff-8fff-ffffffffffff' };
    });
    const user = renderPage();
    await user.click(await screen.findByRole('checkbox', { name: 'Selecionar 2026-000123' }));
    await user.click(screen.getByRole('checkbox', { name: 'Selecionar 2026-000130' }));
    await user.click(screen.getByRole('button', { name: 'Atribuir as 2 selecionadas' }));
    const dialog = await screen.findByRole('dialog', { name: 'Atribuir 2 ocorrências' });
    await user.click(await within(dialog).findByRole('radio', { name: /Equipe Centro/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Atribuir 2' }));
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(
      await screen.findByText(
        '1 ocorrência atribuída à Equipe Centro. 1 tem relato parecido sem decisão: continua na triagem.',
      ),
    ).toBeInTheDocument();
  });
});
