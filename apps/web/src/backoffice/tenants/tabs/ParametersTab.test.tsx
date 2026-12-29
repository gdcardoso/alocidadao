import type { TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { ParametersTab } from './ParametersTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeNeighborhoods: vi.fn(),
    backofficePutNeighborhoods: vi.fn(),
    backofficeResetNeighborhoods: vi.fn(),
  },
}));

const tenant = { id: '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b' } as unknown as TenantDetail;

describe('ParametersTab', () => {
  it('mostra os bairros; o raio de duplicidade não é mais da prefeitura', async () => {
    vi.mocked(api.backofficeNeighborhoods).mockResolvedValue({ count: 0, source: null });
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
            <ParametersTab tenant={tenant} isAdmin />
          </ToastProvider>
        </SessionProvider>
      </QueryClientProvider>,
    );
    expect(await screen.findByRole('heading', { name: 'Bairros' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Raio de duplicidade' })).not.toBeInTheDocument();
  });
});
