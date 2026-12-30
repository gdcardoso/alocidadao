import type { OccurrenceDetail, PanelContext } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { OccurrencePage } from './OccurrencePage';
import { useOpenOccurrencePage, useReturnToRow } from './occurrence-page';

vi.mock('../api', () => ({
  api: { panelOccurrence: vi.fn(), panelSearch: vi.fn() },
}));

const panelOccurrence = vi.mocked(api.panelOccurrence);
const panelSearch = vi.mocked(api.panelSearch);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const occurrenceId = '11111111-1111-4111-8111-111111111111';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

function detail(): OccurrenceDetail {
  return {
    publication: null,
    id: occurrenceId,
    status: 'triage',
    statusSince: new Date().toISOString(),
    category: {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 15,
      defaultDeadlineDays: 5,
      departmentId: '44444444-4444-4444-8444-444444444444',
      departmentName: 'Obras',
    },
    address: 'Rua das Flores, 120',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 3,
    requests: [1, 2, 3].map((n) => ({
      id: `aaaaaaa${n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`,
      protocol: `2026-00012${n + 2}`,
      description: `Relato ${n}`,
      createdAt: '2026-10-20T15:00:00.000Z',
      distanceM: n * 5,
      photoUrl: n === 1 ? 'https://example.test/foto.jpg' : null,
      problem: null,
      answers: [],
      anonymous: false,
      hasRisk: false,
    })),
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

/** Lista simulada: abre a tela cheia como as filas do painel e devolve o foco na volta. */
function FakeList() {
  const open = useOpenOccurrencePage();
  useReturnToRow();
  return (
    <table>
      <tbody>
        <tr data-row-id={occurrenceId} tabIndex={0}>
          <td>
            <button type="button" onClick={() => open(occurrenceId, '2026-000123')}>
              Abrir 2026-000123
            </button>
          </td>
        </tr>
      </tbody>
    </table>
  );
}

function renderAt(entry: string) {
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
            <MemoryRouter initialEntries={[entry]}>
              <Routes>
                <Route path="/solicitacoes" element={<FakeList />} />
                <Route path="/relatos/:protocol" element={<OccurrencePage />} />
              </Routes>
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
  sessionStorage.clear();
  panelOccurrence.mockResolvedValue(detail());
});

describe('tela cheia da ocorrência (#47)', () => {
  it('pela lista: abre sem buscar o protocolo e o Voltar devolve a lista com o foco na linha', async () => {
    const user = renderAt('/solicitacoes?status=open&ocorrencia=' + occurrenceId);
    await user.click(screen.getByRole('button', { name: 'Abrir 2026-000123' }));
    expect(screen.getByTestId('location')).toHaveTextContent('/relatos/2026-000123');
    expect(await screen.findByRole('heading', { name: 'Buraco na via' })).toBeInTheDocument();
    expect(panelSearch).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    // Sem a prévia (`?ocorrencia=`) por cima, mas com os filtros.
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/solicitacoes\?status=open$/);
    const row = await screen.findByRole('row');
    await vi.waitFor(() => expect(row).toHaveFocus());
  });

  it('pelo link: acha a ocorrência pelo protocolo e mostra tudo em duas colunas', async () => {
    panelSearch.mockResolvedValue({
      items: [
        {
          occurrenceId,
          protocol: '2026-000123',
          categoryName: 'Buraco na via',
          address: 'Rua das Flores, 120',
          location: { lat: -23.55, lng: -46.63 },
          status: 'triage',
        },
      ],
    });
    const user = renderAt('/relatos/2026-000123');
    expect(await screen.findByRole('heading', { name: 'Buraco na via' })).toBeInTheDocument();
    expect(panelSearch).toHaveBeenCalledWith(tenantId, '2026-000123');
    expect(panelOccurrence).toHaveBeenCalledWith(tenantId, occurrenceId);
    expect(screen.getAllByText(/Protocolo 2026-000123/).length).toBeGreaterThan(0);

    const page = screen.getByRole('article', { name: 'Detalhe da ocorrência' });
    // Todos os relatos de uma vez (a gaveta mostra dois e "Ver os outros").
    for (const text of ['Relato 1', 'Relato 2', 'Relato 3']) {
      expect(within(page).getByText(text)).toBeInTheDocument();
    }
    expect(screen.queryByRole('button', { name: /Ver os outros/ })).toBeNull();
    // A foto grande abre no tamanho real.
    expect(screen.getByRole('link', { name: 'Abrir a foto em tamanho real' })).toHaveAttribute(
      'href',
      'https://example.test/foto.jpg',
    );
    // Situação e ações juntas, sem o botão de fechar da gaveta.
    const side = screen.getByRole('region', { name: 'Situação e ações' });
    expect(within(side).getByText('Na triagem')).toBeInTheDocument();
    expect(within(side).getByRole('button', { name: 'Atribuir a uma equipe' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Fechar painel' })).toBeNull();

    // Sem lista de origem, o Voltar leva a Todos os relatos.
    await user.click(screen.getByRole('button', { name: 'Voltar' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/solicitacoes$/);
  });

  it('protocolo que não existe (ou de outra secretaria) diz isso, com a saída', async () => {
    panelSearch.mockResolvedValue({ items: [] });
    renderAt('/relatos/2026-999999');
    expect(await screen.findByText(/Relato não encontrado/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voltar para os relatos' })).toBeInTheDocument();
    expect(panelOccurrence).not.toHaveBeenCalled();
  });
});
