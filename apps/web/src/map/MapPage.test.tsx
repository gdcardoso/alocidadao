import { NO_NEIGHBORHOOD, type OccurrencePoint, type PanelContext } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@alocidadao/api-client';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { MapPage } from './MapPage';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({
  api: {
    panelOccurrences: vi.fn(),
    panelSearch: vi.fn(),
    panelOccurrence: vi.fn(),
    panelNeighborhoods: vi.fn(),
    panelOccurrenceSummary: vi.fn(),
  },
}));
// O MapLibre precisa de WebGL, que o jsdom não tem.
vi.mock('./OccurrenceMap', () => ({ OccurrenceMap: () => null }));

const panelOccurrences = vi.mocked(api.panelOccurrences);
const panelNeighborhoods = vi.mocked(api.panelNeighborhoods);
const panelOccurrenceSummary = vi.mocked(api.panelOccurrenceSummary);
const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const holes = '33333333-3333-4333-8333-333333333333';
const lights = '44444444-4444-4444-8444-444444444444';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

function point(id: string, categoryId: string, categoryName: string): OccurrencePoint {
  return {
    id,
    location: { lat: -23.5, lng: -46.6 },
    categoryId,
    categoryName,
    icon: null,
    iconGroup: 'infrastructure',
    status: 'triage',
    requestCount: 1,
    hasRisk: false,
    address: 'Rua das Flores, 120',
    statusSince: '2026-10-20T12:00:00.000Z',
    deadlineStatus: 'none',
    dueAt: null,
  };
}

function Location() {
  const location = useLocation();
  return <output data-testid="location">{location.search}</output>;
}

function renderPage(path = '/mapa') {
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
              <MapPage />
              <Location />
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
  panelNeighborhoods.mockResolvedValue({ items: ['Centro', 'Vila Nova'], source: 'tenant' });
  panelOccurrenceSummary.mockResolvedValue({
    triage: 5,
    inProgress: 7,
    pendingUtility: 0,
    dueSoon: 2,
    overdue: 1,
  });
  panelOccurrences.mockImplementation(async (_tenant, params) => {
    const all = [
      point('11111111-1111-4111-8111-111111111111', lights, 'Iluminação'),
      point('22222222-2222-4222-8222-222222222222', holes, 'Buraco na via'),
    ];
    const items = params.categoryId ? all.filter((p) => p.categoryId === params.categoryId) : all;
    return { total: items.length, items };
  });
});

describe('map page', () => {
  it('shows the subtitle and keeps the filters in the url', async () => {
    const user = renderPage();
    expect(
      await screen.findByText(
        metaText('2 ocorrências na triagem, em atendimento ou pendentes · todo o período'),
      ),
    ).toBeInTheDocument();
    // Sem filtro fora do padrão, nada a limpar.
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
    expect(panelOccurrences).toHaveBeenCalledWith(tenantId, {
      status: 'open_and_in_progress',
      days: null,
    });

    await user.selectOptions(screen.getByLabelText('Período'), '30');
    expect(screen.getByTestId('location')).toHaveTextContent('?periodo=30');
    expect(screen.getByText('Período: 30 dias')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^$/);
  });

  it('a failed load says so on the map and the retry brings the points', async () => {
    panelOccurrences.mockRejectedValueOnce(new ApiError(500, { code: 'internal' }));
    const user = renderPage();
    expect(
      await screen.findByText('Não foi possível carregar os pontos do mapa.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Nenhuma ocorrência com estes filtros.')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(
      await screen.findByText(
        metaText('2 ocorrências na triagem, em atendimento ou pendentes · todo o período'),
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
  });

  it('category options come from the map without the category filter', async () => {
    const user = renderPage();
    const select = await screen.findByLabelText('Categoria');
    await screen.findByRole('option', { name: 'Buraco na via' });
    expect([...(select as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      'todas',
      'Buraco na via',
      'Iluminação',
    ]);
    await user.selectOptions(select, holes);
    expect(await screen.findByText('Categoria: Buraco na via')).toBeInTheDocument();
    expect(
      await screen.findByText(
        metaText('1 ocorrência na triagem, em atendimento ou pendente · todo o período'),
      ),
    ).toBeInTheDocument();
    // A lista não encolhe com a categoria escolhida.
    expect((select as HTMLSelectElement).options).toHaveLength(3);
  });

  it('empty map shows the card', async () => {
    panelOccurrences.mockResolvedValue({ total: 0, items: [] });
    renderPage('/mapa?status=abertas');
    expect(await screen.findByText('Nenhuma ocorrência com estes filtros.')).toBeInTheDocument();
    expect(screen.getByText('Status: na triagem')).toBeInTheDocument();
  });

  it('shows "Sem bairro" as the last option and sends the neighborhood', async () => {
    const user = renderPage();
    const select = (await screen.findByLabelText('Bairro')) as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual([
      'todos',
      'Centro',
      'Vila Nova',
      'Sem bairro',
    ]);
    expect(screen.getByText('Bairro: todos')).toBeInTheDocument();
    await user.selectOptions(select, 'Vila Nova');
    expect(screen.getByTestId('location')).toHaveTextContent('?bairro=Vila+Nova');
    await waitFor(() =>
      expect(panelOccurrences).toHaveBeenCalledWith(tenantId, {
        status: 'open_and_in_progress',
        days: null,
        neighborhood: 'Vila Nova',
      }),
    );
    await user.selectOptions(select, NO_NEIGHBORHOOD);
    expect(await screen.findByText('Bairro: Sem bairro')).toBeInTheDocument();
    await waitFor(() =>
      expect(panelOccurrences).toHaveBeenCalledWith(tenantId, {
        status: 'open_and_in_progress',
        days: null,
        neighborhood: NO_NEIGHBORHOOD,
      }),
    );
  });

  it('hides the neighborhood filter when the tenant has none', async () => {
    panelNeighborhoods.mockResolvedValue({ items: [], source: null });
    renderPage();
    await screen.findByLabelText('Categoria');
    await waitFor(() => expect(panelOccurrences).toHaveBeenCalled());
    expect(screen.queryByLabelText('Bairro')).not.toBeInTheDocument();
  });

  it('ignores ?bairro when the tenant has no neighborhoods', async () => {
    panelNeighborhoods.mockResolvedValue({ items: [], source: null });
    renderPage('/mapa?bairro=Centro');
    await screen.findByText(
      metaText('2 ocorrências na triagem, em atendimento ou pendentes · todo o período'),
    );
    for (const call of panelOccurrences.mock.calls) {
      expect(call[1]).not.toHaveProperty('neighborhood');
    }
  });

  it('ignores ?bairro not in the tenant list', async () => {
    renderPage('/mapa?bairro=Inexistente');
    const select = (await screen.findByLabelText('Bairro')) as HTMLSelectElement;
    await screen.findByText(
      metaText('2 ocorrências na triagem, em atendimento ou pendentes · todo o período'),
    );
    expect([...select.options].map((o) => o.text)).toEqual([
      'todos',
      'Centro',
      'Vila Nova',
      'Sem bairro',
    ]);
    expect(screen.getByText('Bairro: todos')).toBeInTheDocument();
    for (const call of panelOccurrences.mock.calls.slice(-1)) {
      expect(call[1]).not.toHaveProperty('neighborhood');
    }
  });

  it('strip click filters the map, shows the numbers and the second click resets', async () => {
    const user = renderPage();
    const overdue = await screen.findByRole('button', { name: 'Atrasadas: 1' });
    expect(screen.getByRole('button', { name: 'Na triagem: 5' })).toBeInTheDocument();
    expect(panelOccurrenceSummary).toHaveBeenCalledWith(tenantId, { days: null });

    await user.click(overdue);
    expect(screen.getByTestId('location')).toHaveTextContent('?prazo=atrasadas');
    expect(screen.getByRole('button', { name: 'Atrasadas: 1' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await waitFor(() =>
      expect(panelOccurrences).toHaveBeenCalledWith(tenantId, {
        status: 'open_and_in_progress',
        days: null,
        deadline: 'overdue',
      }),
    );
    expect(screen.getByText('Prazo: atrasadas')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Atrasadas: 1' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^$/);
  });

  it('choosing a deadline keeps the triage status (the triage has a deadline too)', async () => {
    const user = renderPage('/mapa?status=abertas');
    await user.selectOptions(await screen.findByLabelText('Prazo'), 'due_soon');
    expect(screen.getByTestId('location')).toHaveTextContent('?status=abertas&prazo=vencendo');
  });

  it('list view opens an occurrence from the keyboard-friendly list', async () => {
    const user = renderPage();
    const toggle = await screen.findByRole('button', { name: 'Ver em lista (2)' });
    await user.click(toggle);
    const list = screen.getByRole('region', { name: 'Ocorrências no mapa' });
    expect(within(list).getByRole('heading', { name: '2 ocorrências' })).toBeInTheDocument();
    await user.click(within(list).getByRole('button', { name: /Buraco na via/ }));
    expect(screen.getByTestId('location')).toHaveTextContent(
      'ocorrencia=22222222-2222-4222-8222-222222222222',
    );
  });
});
