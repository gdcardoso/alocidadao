import type { TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { CategoriesTab } from './CategoriesTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeTenantCategories: vi.fn(),
    backofficeTenantWorkflows: vi.fn(),
    backofficeUpdateTenantActivity: vi.fn(),
  },
}));

const load = vi.mocked(api.backofficeTenantCategories);
const loadWorkflows = vi.mocked(api.backofficeTenantWorkflows);
const setCategoryWorkflow = vi.mocked(api.backofficeUpdateTenantActivity);

const tenant = { id: '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b' } as unknown as TenantDetail;

function renderTab(isAdmin = false, onOpenPanel = vi.fn()) {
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
          <CategoriesTab tenant={tenant} isAdmin={isAdmin} onOpenPanel={onOpenPanel} />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return onOpenPanel;
}

const pothole = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Buraco',
  icon: 'construction',
  iconGroup: 'infrastructure' as const,
  departmentId: '11111111-1111-4111-8111-111111111111',
  departmentName: 'Obras',
  workflowId: null,
  workflowName: null,
  defaultDeadlineDays: 5,
  clusterRadiusM: 50,
  active: true,
  effectiveWorkflowName: 'Fluxo padrão',
};

describe('CategoriesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadWorkflows.mockResolvedValue({
      items: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          name: 'Buraco 3 Postos',
          description: null,
          isDefault: false,
          sourceTemplateVersionId: null,
          publishedVersionNumber: 1,
          hasDraft: false,
          categories: [],
          versions: [],
        },
      ],
    });
  });

  it('shows the rows read-only for support and opens the panel at /categorias', async () => {
    load.mockResolvedValue({ items: [pothole] });
    const onOpenPanel = renderTab(false);

    expect(await screen.findByText('Buraco')).toBeInTheDocument();
    expect(screen.getByText('50 m')).toBeInTheDocument();
    expect(screen.getByText('Fluxo padrão')).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(tenant.id);
    expect(screen.queryByRole('combobox')).toBeNull();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Abrir Categorias no painel' }));
    expect(onOpenPanel).toHaveBeenCalledWith('/categorias');
  });

  it('allows admin to change the workflow of a category', async () => {
    load.mockResolvedValue({ items: [pothole] });
    setCategoryWorkflow.mockResolvedValue({
      categoryId: pothole.id,
      activityId: '66666666-6666-4666-8666-666666666666',
      name: pothole.name,
      icon: pothole.icon,
      iconGroup: pothole.iconGroup,
      zones: ['urban'],
      groupName: null,
      mode: 'request',
      departmentId: pothole.departmentId,
      departmentName: pothole.departmentName,
      deadlineDays: 5,
      workflowId: '55555555-5555-4555-8555-555555555555',
      workflowName: 'Buraco 3 Postos',
      links: [],
      missingLinks: [],
      active: true,
      activityActive: true,
      openRequestCount: 0,
    });
    renderTab(true);

    const user = userEvent.setup();
    const select = await screen.findByLabelText('Workflow de Buraco');
    await user.selectOptions(select, '55555555-5555-4555-8555-555555555555');
    // Não salva ao escolher: a confirmação diz o efeito antes.
    expect(setCategoryWorkflow).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Trocar o fluxo de Buraco?' });
    expect(
      within(dialog).getByText(
        'As novas ocorrências de Buraco passam a seguir Buraco 3 Postos. As que já estão abertas continuam no fluxo em que estão.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Trocar fluxo' }));
    expect(setCategoryWorkflow).toHaveBeenCalledWith(tenant.id, pothole.id, {
      workflowId: '55555555-5555-4555-8555-555555555555',
    });
    expect(await screen.findByText('Buraco passa a seguir Buraco 3 Postos.')).toBeInTheDocument();
  });

  it('cancelling the workflow change saves nothing and keeps the current workflow', async () => {
    load.mockResolvedValue({ items: [pothole] });
    renderTab(true);
    const user = userEvent.setup();
    const select = await screen.findByLabelText('Workflow de Buraco');
    await user.selectOptions(select, '55555555-5555-4555-8555-555555555555');
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(setCategoryWorkflow).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(select).toHaveValue(pothole.workflowId ?? '');
  });

  it('shows an alert when loading fails', async () => {
    load.mockRejectedValue(new Error('boom'));
    renderTab(false);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar');
  });
});
