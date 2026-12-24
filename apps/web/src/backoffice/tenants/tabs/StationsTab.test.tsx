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
    backofficeDepartmentCatalog: vi.fn(),
  },
}));

const listStations = vi.mocked(api.backofficeTenantStations);
const updateStation = vi.mocked(api.backofficeUpdateStation);
const listCatalog = vi.mocked(api.backofficeDepartmentCatalog);

const tenant = { id: '11111111-1111-4111-8111-111111111111' } as TenantDetail;

const central: StationRow = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Prefeitura',
  kind: 'central',
  active: true,
  description: 'Central de atendimento',
  catalogId: null,
  categoryCount: 0,
  activeCategoryCount: 0,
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
  catalogId: '9b1f4c2d-0000-4000-8000-000000000001',
  categoryCount: 3,
  activeCategoryCount: 3,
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
    expect(screen.queryByRole('button', { name: 'Adicionar secretarias' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ações de/ })).not.toBeInTheDocument();
  });

  it('desligar em uso abre já a recusa, pelas contagens da linha, sem chamar a API', async () => {
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Ações de Secretaria de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desligar' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Não dá para desligar Secretaria de Obras',
    });
    expect(updateStation).not.toHaveBeenCalled();
    const items = within(dialog)
      .getAllByRole('listitem')
      .map((item) => item.textContent);
    expect(items).toEqual([
      '3 categorias ativas: o admin da prefeitura muda a secretaria delas ou as desativa no painel, em Categorias.',
      '2 equipes ativas: mova as equipes para outra secretaria ou desative-as no painel da prefeitura, em Equipes e agentes (pelo modo suporte).',
      '1 gestor: o admin da prefeitura tira esta secretaria dele no painel, em Equipes e agentes › Gestores.',
      '1 workflow publicado: publique uma versão sem esta secretaria nas etapas, na aba Workflows.',
    ]);
    // Nada foi tentado: sem "Nada foi desligado".
    expect(within(dialog).queryByText('Nada foi desligado.')).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Entendi' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('desligar livre pede confirmação; se o servidor recusar (lista velha), diz que nada foi desligado', async () => {
    const free = {
      ...obras,
      categoryCount: 2,
      activeCategoryCount: 0,
      teamCount: 0,
      managerCount: 0,
      publishedWorkflowCount: 0,
    };
    listStations.mockResolvedValue({ items: [central, free] });
    updateStation.mockRejectedValueOnce(
      new ApiError(409, {
        code: 'station_in_use',
        inUse: { categories: 0, teams: 1, managers: 0, publishedWorkflows: 0 },
      }),
    );
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Ações de Secretaria de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desligar' }));
    const confirm = await screen.findByRole('dialog', { name: 'Desligar Secretaria de Obras?' });
    expect(updateStation).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Desligar' }));
    expect(updateStation).toHaveBeenCalledWith(tenant.id, obras.id, { active: false });
    const refused = await screen.findByRole('dialog', {
      name: 'Não dá para desligar Secretaria de Obras',
    });
    expect(within(refused).getByText('Nada foi desligado.')).toBeVisible();
  });

  it('liga de novo uma desligada; a central não tem desligar', async () => {
    listStations.mockResolvedValue({ items: [central, { ...obras, active: false }] });
    updateStation.mockResolvedValue({ ...obras, active: true });
    const user = renderTab(true);
    expect(await screen.findByText('Desligada')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Ações de Secretaria de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Ligar de novo' }));
    expect(updateStation).toHaveBeenCalledWith(tenant.id, obras.id, { active: true });
    expect(await screen.findByText('Secretaria de Obras ligada de novo.')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ações de Prefeitura' }));
    expect(screen.getByRole('menuitem', { name: 'Editar' })).toBeVisible();
    expect(screen.queryByRole('menuitem', { name: 'Desligar' })).not.toBeInTheDocument();
  });

  it('editar uma do catálogo: nome só leitura, sem opção de central, só a descrição vai', async () => {
    updateStation.mockResolvedValue(obras);
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Ações de Secretaria de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar Secretaria de Obras' });
    // Nome do catálogo é texto, não campo: o foco vai direto para a descrição.
    expect(
      within(dialog).queryByRole('textbox', { name: 'Nome da secretaria' }),
    ).not.toBeInTheDocument();
    expect(within(dialog).getByText('Secretaria de Obras', { selector: 'p' })).toBeVisible();
    expect(within(dialog).getByLabelText('Descrição nesta prefeitura')).toHaveFocus();
    expect(within(dialog).queryByRole('checkbox')).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Descrição nesta prefeitura'), 'Ruas e calçadas');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(updateStation).toHaveBeenCalledWith(tenant.id, obras.id, {
      description: 'Ruas e calçadas',
    });
  });

  it('ligar de novo uma desativada no catálogo explica o que fazer', async () => {
    listStations.mockResolvedValue({ items: [central, { ...obras, active: false }] });
    updateStation.mockRejectedValue(new ApiError(409, { code: 'catalog_entry_inactive' }));
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Ações de Secretaria de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Ligar de novo' }));
    expect(
      await screen.findByText(
        'Secretaria de Obras está desativada no catálogo. Reative-a na página Secretarias do menu antes de ligar de novo.',
      ),
    ).toBeVisible();
  });

  it('Adicionar secretarias abre o catálogo sem as ligadas, mas com as desligadas', async () => {
    const saude = '9b1f4c2d-0000-4000-8000-000000000002';
    listStations.mockResolvedValue({
      items: [
        central,
        obras,
        {
          ...obras,
          id: '55555555-5555-4555-8555-555555555555',
          name: 'Saúde',
          active: false,
          catalogId: saude,
        },
      ],
    });
    listCatalog.mockResolvedValue({
      items: [
        {
          id: obras.catalogId!,
          name: 'Secretaria de Obras',
          description: null,
          active: true,
          origin: 'base',
          systemKey: null,
          tenantCount: 1,
        },
        {
          id: saude,
          name: 'Saúde',
          description: null,
          active: true,
          origin: 'base',
          systemKey: null,
          tenantCount: 1,
        },
      ],
    });
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Adicionar secretarias' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar secretarias' });
    expect(await within(dialog).findByRole('checkbox', { name: 'Saúde' })).toBeVisible();
    expect(
      within(dialog).queryByRole('checkbox', { name: 'Secretaria de Obras' }),
    ).not.toBeInTheDocument();
  });

  it('editar a central permite trocar o nome', async () => {
    updateStation.mockResolvedValue(central);
    const user = renderTab(true);
    await user.click(await screen.findByRole('button', { name: 'Ações de Prefeitura' }));
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar Prefeitura' });
    const name = within(dialog).getByLabelText('Nome da secretaria');
    await user.clear(name);
    expect(
      within(dialog).getByText('Falta o nome da secretaria (pelo menos 2 letras).'),
    ).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.type(name, 'Central 156');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(updateStation).toHaveBeenCalledWith(tenant.id, central.id, {
      name: 'Central 156',
      description: 'Central de atendimento',
    });
  });
});
