import type { TenantDetail, WorkflowSummary } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { WorkflowsTab } from './WorkflowsTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeTenantWorkflows: vi.fn(),
    backofficeCreateWorkflow: vi.fn(),
  },
}));

const listWorkflows = vi.mocked(api.backofficeTenantWorkflows);

const tenant = { id: '11111111-1111-4111-8111-111111111111' } as TenantDetail;

const defaultWf: WorkflowSummary = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Fluxo padrão',
  description: 'Fluxo padrão da prefeitura',
  isDefault: true,
  sourceTemplateVersionId: null,
  publishedVersionNumber: 1,
  hasDraft: false,
  categories: [{ id: '33333333-3333-4333-8333-333333333333', name: 'Buraco na via' }],
  versions: [
    {
      versionId: '44444444-4444-4444-8444-444444444444',
      versionNumber: 1,
      status: 'published',
      activeInstanceCount: 5,
    },
  ],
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
          <MemoryRouter>
            <WorkflowsTab tenant={tenant} isAdmin={isAdmin} />
          </MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  listWorkflows.mockResolvedValue({ items: [defaultWf] });
});

describe('WorkflowsTab', () => {
  it('renders workflows with version badges and linked categories', async () => {
    renderTab(true);
    expect(await screen.findByText('Fluxo padrão')).toBeVisible();
    expect(screen.getByText('v1 publicada')).toBeVisible();
    expect(screen.getByText('Buraco na via')).toBeVisible();
    expect(screen.getByRole('button', { name: 'Novo workflow' })).toBeVisible();
    expect(screen.getByRole('button', { name: 'Abrir editor' })).toBeVisible();
  });

  it('hides create button for support role', async () => {
    renderTab(false);
    expect(await screen.findByText('Fluxo padrão')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Novo workflow' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Visualizar fluxo' })).toBeVisible();
  });
});
