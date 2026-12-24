import type { TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { TeamsTab } from './TeamsTab';

vi.mock('../../../api', () => ({ api: { backofficeTenantTeams: vi.fn() } }));

const load = vi.mocked(api.backofficeTenantTeams);

const tenant = { id: '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b' } as unknown as TenantDetail;

function renderTab(onOpenPanel = vi.fn()) {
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
        <TeamsTab tenant={tenant} isAdmin={false} onOpenPanel={onOpenPanel} />
      </SessionProvider>
    </QueryClientProvider>,
  );
  return onOpenPanel;
}

describe('TeamsTab', () => {
  beforeEach(() => vi.clearAllMocks());

  it('shows the rows read-only and opens the panel at /equipes', async () => {
    load.mockResolvedValue({
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Turno A',
          departmentId: '11111111-1111-4111-8111-111111111111',
          departmentName: 'Obras',
          baseAddress: null,
          baseLocation: null,
          agentCount: 3,
          activeAgentCount: 2,
          openWorkOrderCount: 4,
          active: true,
          deactivatedAt: null,
        },
      ],
      activeAgentCount: 2,
    });
    const onOpenPanel = renderTab();

    expect(await screen.findByText('Turno A')).toBeInTheDocument();
    expect(screen.getAllByText('Obras')[0]).toBeInTheDocument();
    expect(screen.getAllByText('2 de 3 agentes ativos')[0]).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(tenant.id);
    expect(screen.queryByRole('button', { name: /⋯|menu|editar/i })).toBeNull();

    await userEvent.setup().click(screen.getByRole('button', { name: 'Abrir no painel' }));
    expect(onOpenPanel).toHaveBeenCalledWith('/equipes');
  });

  it('Situação em texto, com as desativadas no fim (#23)', async () => {
    const base = {
      departmentId: '11111111-1111-4111-8111-111111111111',
      departmentName: 'Obras',
      baseAddress: null,
      baseLocation: null,
      agentCount: 1,
      activeAgentCount: 1,
      openWorkOrderCount: 0,
    };
    load.mockResolvedValue({
      items: [
        {
          ...base,
          id: '22222222-2222-4222-8222-222222222222',
          name: 'Antiga',
          active: false,
          deactivatedAt: '2026-12-20T12:00:00.000Z',
        },
        {
          ...base,
          id: '33333333-3333-4333-8333-333333333333',
          name: 'Nova',
          active: true,
          deactivatedAt: null,
        },
      ],
      activeAgentCount: 1,
    });
    renderTab();
    expect(await screen.findByRole('columnheader', { name: 'Situação' })).toBeInTheDocument();
    const rows = screen.getAllByRole('row').slice(1);
    expect(within(rows[0]!).getAllByText('Nova')[0]).toBeInTheDocument();
    expect(within(rows[0]!).getAllByText('Ativa')[0]).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText('Antiga')[0]).toBeInTheDocument();
    expect(within(rows[1]!).getAllByText('Desativada')[0]).toBeInTheDocument();
  });

  it('shows an alert when loading fails', async () => {
    load.mockRejectedValue(new Error('boom'));
    renderTab();
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar');
  });

  it('with teams, Cadastrar equipe enters the panel with the create dialog request', async () => {
    load.mockResolvedValue({
      items: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          name: 'Turno A',
          departmentId: '11111111-1111-4111-8111-111111111111',
          departmentName: 'Obras',
          baseAddress: null,
          baseLocation: null,
          agentCount: 0,
          activeAgentCount: 0,
          openWorkOrderCount: 0,
          active: true,
          deactivatedAt: null,
        },
      ],
      activeAgentCount: 0,
    });
    const onOpenPanel = renderTab();

    await screen.findByText('Turno A');
    expect(screen.getAllByRole('button', { name: 'Cadastrar equipe' })).toHaveLength(1);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cadastrar equipe' }));
    expect(onOpenPanel).toHaveBeenCalledWith('/equipes?cadastrar=1');
  });

  it('empty state says the register is in the panel and offers the button', async () => {
    load.mockResolvedValue({ items: [], activeAgentCount: 0 });
    const onOpenPanel = renderTab();

    expect(await screen.findByText('Nenhuma equipe cadastrada.')).toBeVisible();
    expect(
      screen.getByText(/Equipes e agentes são cadastrados no painel da prefeitura/),
    ).toBeVisible();
    const buttons = screen.getAllByRole('button', { name: 'Cadastrar equipe' });
    expect(buttons).toHaveLength(1);
    await userEvent.setup().click(buttons[0]!);
    expect(onOpenPanel).toHaveBeenCalledWith('/equipes?cadastrar=1');
  });

  it('while loading, Cadastrar equipe is not shown yet', () => {
    load.mockReturnValue(new Promise(() => {}));
    renderTab();
    expect(screen.getAllByText('Carregando…')[0]).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Cadastrar equipe' })).toBeNull();
  });

  it('when loading fails, Cadastrar equipe stays available at the top', async () => {
    load.mockRejectedValue(new Error('boom'));
    const onOpenPanel = renderTab();
    await screen.findByRole('alert');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Cadastrar equipe' }));
    expect(onOpenPanel).toHaveBeenCalledWith('/equipes?cadastrar=1');
  });
});
