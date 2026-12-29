import { ApiError } from '@alocidadao/api-client';
import type {
  AvailableActivity,
  TenantActivitiesResponse,
  TenantActivity,
  TenantDetail,
} from '@alocidadao/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { Route } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { renderAt, uuid } from '../../activities/test-helpers';
import { ActivitiesTab } from './ActivitiesTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeTenantActivities: vi.fn(),
    backofficeReleaseActivities: vi.fn(),
    backofficeUpdateTenantActivity: vi.fn(),
  },
}));

const mocked = vi.mocked(api);
const tenant = { id: '11111111-1111-4111-8111-111111111111', status: 'active' } as TenantDetail;
const OBRAS = uuid();
const SAUDE = uuid();
const FLUXO = uuid();
const LINK = uuid();

function release(name: string, extra: Partial<TenantActivity> = {}): TenantActivity {
  return {
    categoryId: uuid(),
    activityId: uuid(),
    name,
    icon: 'construction',
    iconGroup: 'infrastructure',
    zones: ['urban'],
    groupName: 'Vias',
    mode: 'request',
    departmentId: OBRAS,
    departmentName: 'Obras',
    deadlineDays: 7,
    workflowId: null,
    workflowName: null,
    links: [],
    missingLinks: [],
    active: true,
    activityActive: true,
    openRequestCount: 0,
    ...extra,
  };
}

function available(name: string, extra: Partial<AvailableActivity> = {}): AvailableActivity {
  return {
    activityId: uuid(),
    name,
    icon: 'trees',
    iconGroup: 'environment',
    zones: ['urban'],
    groupId: null,
    groupName: null,
    mode: 'request',
    blockedReason: null,
    ...extra,
  };
}

const tapa = release('Tapa-buraco', { openRequestCount: 4 });
const iptu = release('IPTU', {
  mode: 'link_only',
  links: [{ fieldId: LINK, label: 'Emitir guia', url: null }],
  missingLinks: [LINK],
});
const poda = available('Poda', { zones: ['urban', 'rural'] });
const roçada = available('Roçada');

function response(extra: Partial<TenantActivitiesResponse> = {}): TenantActivitiesResponse {
  return {
    items: [tapa, iptu],
    available: [poda, roçada],
    departments: [
      { id: OBRAS, name: 'Obras' },
      { id: SAUDE, name: 'Saúde' },
    ],
    workflows: [
      { id: uuid(), name: 'Fluxo padrão', isDefault: true },
      { id: FLUXO, name: 'Fluxo rápido', isDefault: false },
    ],
    ...extra,
  };
}

function renderTab(isAdmin = true) {
  return renderAt(
    '/backoffice/prefeituras/x?aba=atividades',
    <Route
      path="/backoffice/prefeituras/x"
      element={<ActivitiesTab tenant={tenant} isAdmin={isAdmin} onOpenPanel={vi.fn()} />}
    />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  mocked.backofficeTenantActivities.mockResolvedValue(response());
});

describe('ActivitiesTab', () => {
  it('lista com secretaria, prazo e o alerta de link sem URL', async () => {
    renderTab();
    const table = await screen.findByRole('table');
    expect(within(table).getAllByText('Obras')).not.toHaveLength(0);
    expect(within(table).getAllByText('7 dias')).not.toHaveLength(0);
    expect(within(table).getAllByText('Sem URL: fora do app')).not.toHaveLength(0);
  });

  it('suporte só vê: sem liberar e sem ações', async () => {
    renderTab(false);
    await screen.findByRole('table');
    expect(screen.queryByRole('button', { name: 'Liberar atividades' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ações de/ })).not.toBeInTheDocument();
  });

  it('libera duas de uma vez com a mesma secretaria e o mesmo prazo', async () => {
    mocked.backofficeReleaseActivities.mockResolvedValue(response());
    const { user } = renderTab();
    await user.click(await screen.findByRole('button', { name: 'Liberar atividades' }));
    const dialog = screen.getByRole('dialog', { name: 'Liberar atividades' });
    await user.click(within(dialog).getByRole('checkbox', { name: /Marcar todas as 2/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    const values = screen.getByRole('dialog', { name: 'Secretaria, prazo e workflow' });
    expect(within(values).getByRole('button', { name: 'Liberar 2' })).toBeDisabled();
    await user.selectOptions(within(values).getByLabelText('Secretaria'), OBRAS);
    const deadline = within(values).getByLabelText('Prazo (dias)');
    await user.clear(deadline);
    await user.type(deadline, '10');
    await user.click(within(values).getByRole('button', { name: 'Liberar 2' }));
    await waitFor(() =>
      expect(mocked.backofficeReleaseActivities).toHaveBeenCalledWith(tenant.id, {
        items: [
          { activityId: poda.activityId, departmentId: OBRAS, deadlineDays: 10, workflowId: null },
          {
            activityId: roçada.activityId,
            departmentId: OBRAS,
            deadlineDays: 10,
            workflowId: null,
          },
        ],
      }),
    );
    expect(await screen.findByText('2 atividades liberadas.')).toBeVisible();
  });

  it('linha a linha: cada atividade com a sua secretaria', async () => {
    mocked.backofficeReleaseActivities.mockResolvedValue(response());
    const { user } = renderTab();
    await user.click(await screen.findByRole('button', { name: 'Liberar atividades' }));
    let dialog = screen.getByRole('dialog', { name: 'Liberar atividades' });
    await user.click(within(dialog).getByRole('checkbox', { name: /Poda/ }));
    await user.click(within(dialog).getByRole('checkbox', { name: /Roçada/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Continuar' }));
    dialog = screen.getByRole('dialog', { name: 'Secretaria, prazo e workflow' });
    await user.click(within(dialog).getByRole('checkbox', { name: /Mesma secretaria/ }));
    await user.selectOptions(within(dialog).getByLabelText('Secretaria de Poda'), OBRAS);
    await user.selectOptions(within(dialog).getByLabelText('Secretaria de Roçada'), SAUDE);
    await user.selectOptions(within(dialog).getByLabelText('Workflow de Roçada'), FLUXO);
    await user.click(within(dialog).getByRole('button', { name: 'Liberar 2' }));
    await waitFor(() =>
      expect(mocked.backofficeReleaseActivities).toHaveBeenCalledWith(tenant.id, {
        items: [
          { activityId: poda.activityId, departmentId: OBRAS, deadlineDays: 7, workflowId: null },
          {
            activityId: roçada.activityId,
            departmentId: SAUDE,
            deadlineDays: 7,
            workflowId: FLUXO,
          },
        ],
      }),
    );
  });

  it('sem secretaria ligada, a atividade aparece bloqueada com o motivo e o atalho', async () => {
    mocked.backofficeTenantActivities.mockResolvedValue(
      response({
        items: [],
        departments: [],
        available: [available('Poda', { blockedReason: 'department_missing' })],
      }),
    );
    const { user } = renderTab();
    expect(await screen.findByRole('link', { name: 'Ir para Secretarias' })).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Liberar atividades' }));
    const dialog = screen.getByRole('dialog', { name: 'Liberar atividades' });
    const box = within(dialog).getByRole('checkbox', { name: /Poda/ });
    expect(box).toBeDisabled();
    expect(box).toHaveAccessibleDescription('Nenhuma secretaria ligada nesta prefeitura');
    expect(within(dialog).getByRole('link', { name: 'Ligar secretarias' })).toHaveAttribute(
      'href',
      expect.stringContaining('?aba=postos'),
    );
  });

  it('recusa do lote diz qual atividade', async () => {
    mocked.backofficeReleaseActivities.mockRejectedValue(
      new ApiError(409, { code: 'activity_already_released', activityId: poda.activityId }),
    );
    const { user } = renderTab();
    await user.click(await screen.findByRole('button', { name: 'Liberar atividades' }));
    await user.click(screen.getByRole('checkbox', { name: /Poda/ }));
    await user.click(screen.getByRole('button', { name: 'Continuar' }));
    await user.selectOptions(screen.getByLabelText('Secretaria'), OBRAS);
    await user.click(screen.getByRole('button', { name: 'Liberar' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Poda já está liberada');
  });

  it('edita a secretaria, o prazo e a URL do link', async () => {
    mocked.backofficeUpdateTenantActivity.mockResolvedValue(iptu);
    const { user } = renderTab();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Ações de IPTU' }));
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = screen.getByRole('dialog', { name: 'Liberação de IPTU' });
    await user.selectOptions(within(dialog).getByLabelText('Secretaria'), SAUDE);
    const url = within(dialog).getByLabelText('Emitir guia');
    await user.type(url, 'http://inseguro');
    expect(within(dialog).getByText(/comece com https/)).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.clear(url);
    await user.type(url, 'https://prefeitura.gov.br/iptu');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(mocked.backofficeUpdateTenantActivity).toHaveBeenCalledWith(
        tenant.id,
        iptu.categoryId,
        { departmentId: SAUDE, linkUrls: { [LINK]: 'https://prefeitura.gov.br/iptu' } },
      ),
    );
  });

  it('retirar diz que as abertas continuam', async () => {
    mocked.backofficeUpdateTenantActivity.mockResolvedValue({ ...tapa, active: false });
    const { user } = renderTab();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Ações de Tapa-buraco' }));
    await user.click(screen.getByRole('menuitem', { name: 'Retirar do app' }));
    const dialog = screen.getByRole('dialog', { name: 'Retirar Tapa-buraco do app?' });
    expect(within(dialog).getByText(/As 4 solicitações abertas continuam até o fim/)).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Retirar' }));
    await waitFor(() =>
      expect(mocked.backofficeUpdateTenantActivity).toHaveBeenCalledWith(
        tenant.id,
        tapa.categoryId,
        { active: false },
      ),
    );
  });
});
