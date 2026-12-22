import { ApiError } from '@alocidadao/api-client';
import type { StationRow, TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { StationsTab } from './StationsTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeTenantStations: vi.fn(),
    backofficeCreateStation: vi.fn(),
    backofficeUpdateStation: vi.fn(),
  },
}));

const listStations = vi.mocked(api.backofficeTenantStations);
const createStation = vi.mocked(api.backofficeCreateStation);
const updateStation = vi.mocked(api.backofficeUpdateStation);

const tenant = { id: '11111111-1111-4111-8111-111111111111' } as TenantDetail;

const central: StationRow = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Prefeitura',
  kind: 'central',
  active: true,
  description: 'Posto central da prefeitura',
  categoryCount: 0,
  teamCount: 0,
  managerCount: 1,
  publishedWorkflowCount: 1,
};

const obras: StationRow = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Secretaria de Obras',
  kind: 'regular',
  active: true,
  description: null,
  categoryCount: 3,
  teamCount: 2,
  managerCount: 1,
  publishedWorkflowCount: 1,
};

function renderTab(isAdmin: boolean) {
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
        <ToastProvider>
          <StationsTab tenant={tenant} isAdmin={isAdmin} />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  listStations.mockResolvedValue({ items: [central, obras] });
});

describe('StationsTab', () => {
  it('renders stations with central badge and hides edit controls for support', async () => {
    renderTab(false);
    expect(await screen.findByText('Prefeitura')).toBeVisible();
    expect(screen.getByText('Central')).toBeVisible();
    expect(screen.getByText('Secretaria de Obras')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova secretaria' })).not.toBeInTheDocument();
  });

  it('allows admin to create a station and shows station_in_use message on deactivate refusal', async () => {
    createStation.mockResolvedValue({
      ...obras,
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Vistoria',
    });
    updateStation.mockRejectedValue(new ApiError(409, { code: 'station_in_use' }));

    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Nova secretaria' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova secretaria' });
    await user.type(within(dialog).getByLabelText('Nome da secretaria'), 'Vistoria');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(createStation).toHaveBeenCalledWith(tenant.id, {
      name: 'Vistoria',
      description: null,
      kind: 'regular',
    });

    await user.click(screen.getByRole('button', { name: 'Ações de Secretaria de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desativar' }));
    expect(
      await screen.findByText(
        'Secretaria em uso em um workflow publicado. Remova-a do workflow antes de desativar.',
      ),
    ).toBeInTheDocument();
  });
});
