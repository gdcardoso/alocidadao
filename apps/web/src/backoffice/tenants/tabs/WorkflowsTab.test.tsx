import { ApiError } from '@alocidadao/api-client';
import { type TenantDetail, type WorkflowDetail, type WorkflowSummary } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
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
    backofficeCloneWorkflow: vi.fn(),
  },
}));

const listWorkflows = vi.mocked(api.backofficeTenantWorkflows);
const cloneWorkflow = vi.mocked(api.backofficeCloneWorkflow);
const createWorkflow = vi.mocked(api.backofficeCreateWorkflow);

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
          <MemoryRouter initialEntries={['/aba']}>
            <Routes>
              <Route path="/aba" element={<WorkflowsTab tenant={tenant} isAdmin={isAdmin} />} />
              <Route
                path="/backoffice/prefeituras/:tenantId/workflows/:workflowId"
                element={<p>Editor aberto</p>}
              />
            </Routes>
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

  it('mostra "Clonar workflow" só para o admin', async () => {
    renderTab(false);
    expect(await screen.findByText('Fluxo padrão')).toBeVisible();
    expect(screen.queryByRole('button', { name: /Clonar workflow/ })).not.toBeInTheDocument();
  });

  it('clona com o nome sugerido e abre o editor da cópia', async () => {
    cloneWorkflow.mockResolvedValue({
      id: '55555555-5555-4555-8555-555555555555',
    } as WorkflowDetail);
    const user = renderTab(true);

    await user.click(await screen.findByRole('button', { name: 'Clonar workflow Fluxo padrão' }));
    const dialog = screen.getByRole('dialog', { name: 'Clonar workflow' });
    expect(within(dialog).getByText(/Copia a versão publicada \(v1\)\./)).toBeVisible();
    expect(
      within(dialog).getByText(
        /As etapas que usam a secretaria da categoria ficam sem secretaria na cópia/,
      ),
    ).toBeVisible();
    expect(within(dialog).getByLabelText('Nome do workflow')).toHaveValue('Cópia de Fluxo padrão');
    expect(within(dialog).getByLabelText('Descrição')).toHaveValue('Fluxo padrão da prefeitura');

    await user.click(within(dialog).getByRole('button', { name: 'Clonar e editar' }));

    expect(cloneWorkflow).toHaveBeenCalledWith(tenant.id, defaultWf.id, {
      name: 'Cópia de Fluxo padrão',
      description: 'Fluxo padrão da prefeitura',
    });
    expect(await screen.findByText('Editor aberto')).toBeVisible();
  });

  it('nome repetido mostra o motivo no campo e mantém o diálogo', async () => {
    cloneWorkflow.mockRejectedValue(new ApiError(409, { code: 'workflow_name_taken' }));
    const user = renderTab(true);

    await user.click(await screen.findByRole('button', { name: 'Clonar workflow Fluxo padrão' }));
    const dialog = screen.getByRole('dialog', { name: 'Clonar workflow' });
    await user.click(within(dialog).getByRole('button', { name: 'Clonar e editar' }));

    const name = within(dialog).getByLabelText('Nome do workflow');
    expect(
      await within(dialog).findByText('Já existe um workflow com este nome nesta prefeitura.'),
    ).toBeVisible();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(
      'Já existe um workflow com este nome nesta prefeitura.',
    );
    expect(screen.queryByText('Editor aberto')).not.toBeInTheDocument();
  });

  it('original apagado mostra um motivo que não manda tentar de novo', async () => {
    cloneWorkflow.mockRejectedValue(new ApiError(404, { code: 'workflow_not_found' }));
    const user = renderTab(true);

    await user.click(await screen.findByRole('button', { name: 'Clonar workflow Fluxo padrão' }));
    const dialog = screen.getByRole('dialog', { name: 'Clonar workflow' });
    await user.click(within(dialog).getByRole('button', { name: 'Clonar e editar' }));

    expect(
      await within(dialog).findByText(
        'O workflow original não existe mais. Feche e atualize a lista.',
      ),
    ).toBeVisible();
  });

  it('Novo workflow continua criando, avisando e abrindo o editor', async () => {
    createWorkflow.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    } as WorkflowDetail);
    const user = renderTab(true);

    await user.click(await screen.findByRole('button', { name: 'Novo workflow' }));
    const dialog = screen.getByRole('dialog', { name: 'Novo workflow' });
    expect(within(dialog).getByLabelText('Nome do workflow')).toHaveValue('');
    await user.type(within(dialog).getByLabelText('Nome do workflow'), 'Iluminação');
    await user.click(within(dialog).getByRole('button', { name: 'Criar e editar' }));

    expect(createWorkflow).toHaveBeenCalledWith(tenant.id, {
      name: 'Iluminação',
      description: null,
    });
    expect(await screen.findByText('Editor aberto')).toBeVisible();
    expect(screen.getByText('Workflow criado em rascunho.')).toBeInTheDocument();
  });
});
