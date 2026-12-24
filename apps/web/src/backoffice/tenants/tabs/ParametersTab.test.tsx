import type { TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { clusterRadiusError } from './cluster-radius';
import { ParametersTab } from './ParametersTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeTenantCategories: vi.fn(),
    backofficeUpdateCategoryClusterRadius: vi.fn(),
  },
}));

const load = vi.mocked(api.backofficeTenantCategories);
const updateRadius = vi.mocked(api.backofficeUpdateCategoryClusterRadius);

const tenant = { id: '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b' } as unknown as TenantDetail;

const pothole = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure' as const,
  departmentId: '22222222-2222-4222-8222-222222222222',
  departmentName: 'Obras',
  workflowId: null,
  workflowName: null,
  defaultDeadlineDays: 7,
  clusterRadiusM: 30,
  active: true,
  questions: [],
};

const lamp = {
  ...pothole,
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Iluminação',
  icon: 'lightbulb',
  clusterRadiusM: 25,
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
          <ParametersTab tenant={tenant} isAdmin={isAdmin} />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

describe('clusterRadiusError', () => {
  it('aceita metros inteiros de 1 a 500', () => {
    expect(clusterRadiusError('1')).toBeNull();
    expect(clusterRadiusError('500')).toBeNull();
    expect(clusterRadiusError('')).toBe('Informe o raio em metros.');
    expect(clusterRadiusError('0')).toBe('Use um número inteiro de 1 a 500 metros.');
    expect(clusterRadiusError('501')).toBe('Use um número inteiro de 1 a 500 metros.');
    expect(clusterRadiusError('20.5')).toBe('Use um número inteiro de 1 a 500 metros.');
  });
});

describe('ParametersTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    load.mockResolvedValue({ items: [pothole, lamp] });
  });

  it('o suporte vê o raio de cada categoria, sem editar', async () => {
    renderTab(false);
    expect(screen.getByRole('heading', { name: 'Raio de duplicidade' })).toBeInTheDocument();
    const row = await screen.findByRole('row', { name: /Buraco na via/ });
    expect(within(row).getAllByText('30 m')[0]).toBeInTheDocument();
    expect(within(row).getAllByText('Obras')[0]).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Editar o raio/ })).not.toBeInTheDocument();
    expect(screen.getByText(/Só o Admin da equipe Alô Cidadão altera/)).toBeInTheDocument();
  });

  it('o Admin edita o raio, a validação barra valor fora do intervalo e a lista recarrega', async () => {
    updateRadius.mockResolvedValue({ ...pothole, clusterRadiusM: 40 });
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Editar o raio de Buraco na via' }));
    const dialog = await screen.findByRole('dialog', { name: 'Raio de Buraco na via' });
    const field = within(dialog).getByLabelText('Raio para juntar relatos');
    expect(field).toHaveValue(30);
    const save = within(dialog).getByRole('button', { name: 'Salvar' });
    // Sem mudança, não salva.
    expect(save).toBeDisabled();

    await user.clear(field);
    await user.type(field, '600');
    await user.click(save);
    expect(
      within(dialog).getAllByText('Use um número inteiro de 1 a 500 metros.')[0],
    ).toBeInTheDocument();
    expect(field).toHaveAttribute('aria-invalid', 'true');
    // O foco volta ao campo, que anuncia o limite e o erro.
    expect(field).toHaveFocus();
    expect(field).toHaveAccessibleDescription(/de 1 a 500 m.*Use um número inteiro/);
    expect(updateRadius).not.toHaveBeenCalled();

    load.mockResolvedValue({ items: [{ ...pothole, clusterRadiusM: 40 }, lamp] });
    await user.clear(field);
    await user.type(field, '40');
    expect(
      within(dialog).getByText(
        'Relatos novos a até 40 m de uma ocorrência aberta de Buraco na via passam a ser sugeridos como a mesma ocorrência.',
      ),
    ).toBeInTheDocument();
    await user.click(save);

    expect(updateRadius).toHaveBeenCalledWith(tenant.id, pothole.id, { clusterRadiusM: 40 });
    expect(await screen.findByText('Buraco na via: raio de 40 m.')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    const row = await screen.findByRole('row', { name: /Buraco na via/ });
    expect((await within(row).findAllByText('40 m'))[0]).toBeInTheDocument();
  });

  it('erro da API aparece no rodapé do diálogo, que continua aberto', async () => {
    updateRadius.mockRejectedValue(new Error('falhou'));
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Editar o raio de Iluminação' }));
    const dialog = await screen.findByRole('dialog', { name: 'Raio de Iluminação' });
    const field = within(dialog).getByLabelText('Raio para juntar relatos');
    await user.clear(field);
    await user.type(field, '35');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Raio de Iluminação' })).toBeInTheDocument();
  });

  it('sem categorias, explica o vazio', async () => {
    load.mockResolvedValueOnce({ items: [] });
    renderTab(true);
    expect(await screen.findByText(/Nenhuma categoria cadastrada/)).toBeInTheDocument();
  });

  it('erro ao carregar oferece tentar de novo', async () => {
    load.mockRejectedValueOnce(new Error('falhou'));
    renderTab(false);
    const alert = await screen.findByRole('alert');
    expect(
      within(alert).getAllByText('Não foi possível carregar as categorias.')[0],
    ).toBeInTheDocument();
    expect(within(alert).getByRole('button', { name: 'Tentar de novo' })).toBeInTheDocument();
  });
});
