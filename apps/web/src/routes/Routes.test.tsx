import type { PanelContext, RouteDetail, RouteRow, RouteStop } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type { SelectionMapProps } from '../map/SelectionMap';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { RouteDetailPage } from './RouteDetailPage';
import { RoutesPage } from './RoutesPage';

// Acompanhar e ajustar o roteiro no painel (#13, task 6.0).

vi.mock('../api', () => ({
  api: {
    panelRoutes: vi.fn(),
    panelRoute: vi.fn(),
    panelReorderRoute: vi.fn(),
    panelRemoveRouteStop: vi.fn(),
    panelOccurrence: vi.fn(),
  },
}));

vi.mock('../map/SelectionMap', () => ({
  SelectionMap: (props: SelectionMapProps) => (
    <div role="region" aria-label={props.label}>
      {props.order?.map((id, index) => (
        <span key={id}>{`pino ${index + 1}`}</span>
      ))}
    </div>
  ),
}));

const panelRoutes = vi.mocked(api.panelRoutes);
const panelRoute = vi.mocked(api.panelRoute);
const panelReorderRoute = vi.mocked(api.panelReorderRoute);
const panelRemoveRouteStop = vi.mocked(api.panelRemoveRouteStop);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const routeId = 'ffffffff-ffff-4fff-8fff-ffffffffffff';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

const row: RouteRow = {
  id: routeId,
  name: 'Setor Norte',
  teamId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  teamName: 'Equipe Centro',
  departmentId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  departmentName: 'Obras',
  dueAt: '2099-01-10T02:59:59.000Z',
  createdAt: '2026-12-20T13:00:00.000Z',
  createdByName: 'Carlos Almeida',
  total: 4,
  done: 1,
  pending: 2,
  impeded: 1,
  left: 1,
  closed: false,
  hasRisk: false,
};

const wo = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
const stop = (n: number, state: RouteStop['state'], extra: Partial<RouteStop> = {}): RouteStop => ({
  position: n,
  occurrenceId: `1111111${n}-1111-4111-8111-111111111111`,
  workOrderId: wo(n),
  protocol: `2026-00010${n}`,
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  address: `Rua ${n}`,
  location: { lat: -16.68, lng: -49.25 - n / 100 },
  hasRisk: false,
  state,
  leftReason: null,
  canOpen: true,
  ...extra,
});

const detail: RouteDetail = {
  ...row,
  instructions: 'Levar massa fria.',
  stops: [
    stop(1, 'pending'),
    stop(2, 'done', { hasRisk: true }),
    stop(3, 'pending', { canOpen: false }),
    stop(4, 'impeded'),
    stop(5, 'left', { leftReason: 'Reatribuída a Equipe B' }),
  ],
};

function renderAt(path: string) {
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
              <Routes>
                <Route path="/roteiros" element={<RoutesPage />} />
                <Route path="/roteiros/encerrados" element={<RoutesPage />} />
                <Route path="/roteiros/:id" element={<RouteDetailPage />} />
              </Routes>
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
  panelRoutes.mockImplementation(async (_tenant, { state }) => ({
    items: state === 'open' ? [row] : [],
  }));
  panelRoute.mockResolvedValue(detail);
});

describe('RoutesPage', () => {
  it('lista os em andamento com o andamento e troca para os encerrados', async () => {
    const user = renderAt('/roteiros');
    expect(await screen.findByText('Setor Norte')).toBeInTheDocument();
    expect(screen.getByText('1 de 4 concluída · 1 com impedimento')).toBeInTheDocument();
    // No cartão do celular, o andamento vem na linha de apoio, em itens próprios.
    expect(screen.getByText('1 com impedimento')).toBeInTheDocument();
    expect(screen.getByText('1 roteiro em andamento')).toBeInTheDocument();
    expect(panelRoutes).toHaveBeenCalledWith(tenantId, { state: 'open' });

    await user.click(screen.getByRole('link', { name: 'Encerrados' }));
    expect(await screen.findByText('Nenhum roteiro encerrado.')).toBeInTheDocument();
    expect(panelRoutes).toHaveBeenCalledWith(tenantId, { state: 'closed' });
  });

  it('no cartão do celular, equipe e prazo vão na linha de apoio', async () => {
    renderAt('/roteiros');
    await screen.findByText('Setor Norte');
    // A coluna sai no cartão (CSS) e a mesma informação vem no CardMeta, junto do título.
    expect(screen.getAllByText('Equipe Centro').length).toBeGreaterThanOrEqual(2);
  });

  it('prazo vencido com o tom de atraso e o selo Risco no nome', async () => {
    panelRoutes.mockResolvedValue({
      items: [{ ...row, dueAt: '2020-01-10T02:59:59.000Z', hasRisk: true }],
    });
    renderAt('/roteiros');
    const badge = await screen.findByText('Risco');
    // O selo vem preso à última palavra do nome, que segue inteiro na célula.
    expect(badge.closest('td')).toHaveTextContent(/^Setor NorteRisco/);
    expect(screen.getAllByText(/venceu há/)[0]?.closest('[data-late]')).toHaveAttribute(
      'data-late',
      'true',
    );
  });

  it('nome que termina em data: o selo leva o dia e o mês juntos', async () => {
    panelRoutes.mockResolvedValue({
      items: [{ ...row, name: 'Tapa-buracos Setor Sul — 26 dez', hasRisk: true }],
    });
    renderAt('/roteiros');
    const badge = await screen.findByText('Risco');
    expect(badge.closest('td')!.querySelector('strong + span > strong')).toHaveTextContent(
      /^26 dez$/,
    );
  });

  it('sem roteiro em andamento, o vazio leva à Triagem', async () => {
    panelRoutes.mockResolvedValue({ items: [] });
    renderAt('/roteiros');
    expect(await screen.findByRole('link', { name: 'Ir para a Triagem' })).toHaveAttribute(
      'href',
      '/triagem',
    );
  });
});

describe('RouteDetailPage', () => {
  it('mostra as paradas com estado, motivo e risco, numeradas como no mapa', async () => {
    renderAt(`/roteiros/${routeId}`);
    const list = await screen.findByRole('list', { name: 'Paradas do roteiro' });
    const items = within(list).getAllByRole('listitem');
    // O número fica no círculo; o título traz categoria e protocolo (e o número para o leitor).
    expect(items[0]).toHaveTextContent('Parada 1 · Buraco na via · 2026-000101');
    expect(within(items[0]!).getAllByText(/Parada 1/)).toHaveLength(1);
    expect(within(items[1]!).getByText('Concluída')).toBeInTheDocument();
    expect(within(items[1]!).getByText('Risco')).toBeInTheDocument();
    expect(within(items[3]!).getByText('Com impedimento')).toBeInTheDocument();
    expect(
      within(items[4]!).getByText('Saiu do roteiro: Reatribuída a Equipe B'),
    ).toBeInTheDocument();
    // Quem saiu não tem número; o mapa numera as 4 que seguem.
    expect(within(items[4]!).queryByText(/^Parada/)).not.toBeInTheDocument();
    expect(screen.getByText('pino 4')).toBeInTheDocument();
    expect(screen.queryByText('pino 5')).not.toBeInTheDocument();
    // Sem acesso à gaveta da parada 3 (outra secretaria): sem "Abrir ocorrência".
    expect(
      within(items[2]!).queryByRole('button', { name: /abrir ocorrência/ }),
    ).not.toBeInTheDocument();
    expect(
      within(items[0]!).getByRole('button', {
        name: /^Parada 1 · Buraco na via · 2026-000101\s*: abrir ocorrência$/,
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Levar massa fria.')).toBeInTheDocument();
  });

  it('reordenar mexe só nas pendentes e envia a nova ordem delas', async () => {
    panelReorderRoute.mockResolvedValue(detail);
    const user = renderAt(`/roteiros/${routeId}`);
    await screen.findByRole('list', { name: 'Paradas do roteiro' });
    expect(screen.queryByRole('button', { name: 'Subir 2026-000102' })).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Descer 2026-000101' }));
    // O foco segue no botão que moveu (o nó da lista foi reordenado).
    expect(screen.getByRole('button', { name: 'Descer 2026-000101' })).toHaveFocus();
    expect(
      screen.getByText('2026-000101 agora é a parada 3. Salve para valer.'),
    ).toBeInTheDocument();
    const items = within(screen.getByRole('list', { name: 'Paradas do roteiro' })).getAllByRole(
      'listitem',
    );
    // A pendente 3 ocupa o lugar da 1; a concluída segue em 2.
    expect(within(items[0]!).getByText(/2026-000103/)).toBeInTheDocument();
    expect(within(items[1]!).getByText(/2026-000102/)).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar ordem' }));
    expect(panelReorderRoute).toHaveBeenCalledWith(tenantId, routeId, {
      workOrderIds: [wo(3), wo(1)],
    });
    expect(
      await screen.findByText('Nova ordem salva. O agente vê a ordem nova na próxima atualização.'),
    ).toBeInTheDocument();
  });

  it('tirar do roteiro pede confirmação, explica e atualiza', async () => {
    panelRemoveRouteStop.mockResolvedValue({
      ...detail,
      stops: [stop(1, 'removed'), ...detail.stops.slice(1)],
    });
    const user = renderAt(`/roteiros/${routeId}`);
    const list = await screen.findByRole('list', { name: 'Paradas do roteiro' });
    await user.click(
      within(within(list).getAllByRole('listitem')[0]!).getByRole('button', {
        name: 'Tirar do roteiro',
      }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Tirar 2026-000101 do roteiro?' });
    expect(
      within(dialog).getByText(/continua com a Equipe Centro, com o mesmo prazo, como avulsa/),
    ).toBeInTheDocument();
    expect(panelRemoveRouteStop).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Tirar do roteiro' }));
    expect(panelRemoveRouteStop).toHaveBeenCalledWith(tenantId, routeId, wo(1));
    expect(
      await screen.findByText('2026-000101 saiu do roteiro e segue como atividade avulsa.'),
    ).toBeInTheDocument();
    expect(screen.getByText('Tirada do roteiro')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Paradas' })).toHaveFocus();
  });
});
