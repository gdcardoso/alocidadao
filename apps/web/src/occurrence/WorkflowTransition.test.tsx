import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type OccurrenceDetail,
  type OccurrenceWorkflow,
  type PanelContext,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { MemoryRouter } from 'react-router';
import { PointPanel } from './PointPanel';

vi.mock('../api', () => ({
  api: {
    panelOccurrence: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
    panelExecuteWorkflowTransition: vi.fn(),
    panelReclassifyOccurrence: vi.fn(),
    panelCategoryOptions: vi.fn(),
    panelTeams: vi.fn(),
  },
}));

const panelOccurrence = vi.mocked(api.panelOccurrence);
const panelOccurrenceWorkflow = vi.mocked(api.panelOccurrenceWorkflow);
const panelExecuteTransition = vi.mocked(api.panelExecuteWorkflowTransition);
const panelReclassify = vi.mocked(api.panelReclassifyOccurrence);
const panelCategoryOptions = vi.mocked(api.panelCategoryOptions);

const tenantId = '11111111-1111-4111-8111-111111111111';
const occurrenceId = '22222222-2222-4222-8222-222222222222';
const catPothole = '33333333-3333-4333-8333-333333333333';
const catLight = '44444444-4444-4444-8444-444444444444';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura Teste', status: 'active', bounds: null },
  user: { id: '55555555-5555-4555-8555-555555555555', name: 'Carlos' },
  role: 'tenant_admin',
  departments: [],
};

const detail: OccurrenceDetail = {
  id: occurrenceId,
  status: 'triage',
  statusSince: new Date().toISOString(),
  category: {
    id: catPothole,
    name: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    clusterRadiusM: 15,
    defaultDeadlineDays: 5,
    departmentId: '66666666-6666-4666-8666-666666666666',
    departmentName: 'Obras',
  },
  address: 'Rua A, 10',
  location: { lat: -23.5, lng: -46.6 },
  requestCount: 1,
  requests: [
    {
      id: '77777777-7777-4777-8777-777777777777',
      protocol: '2026-000010',
      description: 'Buraco fundo',
      createdAt: new Date().toISOString(),
      distanceM: 0,
      photoUrl: null,
    },
  ],
  cancelledRequests: [],
  suggestions: [],
  activeWorkOrder: null,
};

const customWorkflow: OccurrenceWorkflow = {
  instanceId: '88888888-8888-4888-8888-888888888888',
  workflowId: '99999999-9999-4999-8999-999999999999',
  workflowName: 'Buraco 3 Postos',
  versionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  versionNumber: 1,
  currentStep: {
    id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    key: 'triagem_central',
    name: 'Triagem na Central',
    stepType: 'review',
    publicStatus: 'open',
    departmentId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    departmentName: 'Central 156',
    slaDays: 2,
    visibleToCitizen: false,
  },
  stepDueAt: new Date(Date.now() + 86_400_000).toISOString(),
  enteredAt: new Date().toISOString(),
  closedAt: null,
  needsFieldAssignment: false,
  availableTransitions: [
    {
      id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
      key: 'encaminhar_obras',
      label: 'Encaminhar para Obras',
      toStepId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      toStepKey: 'parecer_obras',
      toStepName: 'Parecer de Obras',
      toStepType: 'review',
      toStepSlaDays: null,
      toDepartmentId: '66666666-6666-4666-8666-666666666666',
      toDepartmentName: 'Obras',
      requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
      visibleToCitizen: false,
    },
  ],
  history: [
    {
      id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
      eventKind: 'enter',
      fromStepId: null,
      fromStepName: null,
      toStepId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      toStepName: 'Triagem na Central',
      fromDepartmentName: null,
      toDepartmentName: 'Central 156',
      transitionKey: null,
      transitionLabel: null,
      actorName: null,
      comment: null,
      visibleToCitizen: false,
      createdAt: new Date().toISOString(),
    },
  ],
};

function renderPanel() {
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
          <MemoryRouter>
            <ToastProvider>
              <PointPanel occurrenceId={occurrenceId} onClose={vi.fn()} onAssign={vi.fn()} />
            </ToastProvider>
          </MemoryRouter>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  panelOccurrence.mockResolvedValue(detail);
  panelOccurrenceWorkflow.mockResolvedValue(customWorkflow);
  panelCategoryOptions.mockResolvedValue({
    items: [
      {
        id: catPothole,
        name: 'Buraco na via',
        active: true,
        workflowId: '99999999-9999-4999-8999-999999999999',
        workflowName: 'Buraco 3 Postos',
      },
      {
        id: catLight,
        name: 'Poste apagado',
        active: true,
        workflowId: '12121212-1212-4121-8121-121212121212',
        workflowName: 'Fluxo padrão',
      },
      {
        id: '34343434-3434-4343-8343-343434343434',
        name: 'Categoria desativada',
        active: false,
        workflowId: null,
        workflowName: null,
      },
    ],
  });
});

describe('PointPanel workflow integration', () => {
  it('renders current workflow step, enforces required comment on transition and submits', async () => {
    panelExecuteTransition.mockResolvedValue({
      occurrenceId,
      instanceId: customWorkflow.instanceId,
      currentStepId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      currentStepKey: 'parecer_obras',
      currentStepName: 'Parecer de Obras',
      currentDepartmentId: '66666666-6666-4666-8666-666666666666',
      stepDueAt: null,
      workOrderId: null,
    });

    const user = renderPanel();
    expect(await screen.findByText('Triagem na Central')).toBeVisible();
    expect(screen.getByText('Posto: Central 156')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Encaminhar para Obras' }));
    const dialog = await screen.findByRole('dialog', { name: 'Encaminhar para Obras' });
    const confirmBtn = within(dialog).getByRole('button', { name: 'Confirmar' });
    expect(confirmBtn).toBeDisabled();

    await user.type(
      within(dialog).getByLabelText('Comentário interno'),
      'Encaminhado para vistoria',
    );
    expect(confirmBtn).toBeEnabled();
    await user.click(confirmBtn);

    expect(panelExecuteTransition).toHaveBeenCalledWith(tenantId, occurrenceId, {
      transition: 'encaminhar_obras',
      comment: 'Encaminhado para vistoria',
    });
    expect(await screen.findByText('Movida para Parecer de Obras.')).toBeVisible();
  });

  it('allows reclassifying the occurrence via dialog', async () => {
    panelReclassify.mockResolvedValue({
      occurrenceId,
      categoryId: catLight,
      workflowChanged: true,
      instanceId: customWorkflow.instanceId,
      currentStepId: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
      currentStepName: 'Triagem',
    });

    const user = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Reclassificar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reclassificar ocorrência' });
    // Inativa não aparece; sem categoria escolhida, sem aviso.
    expect(within(dialog).queryByRole('option', { name: 'Categoria desativada' })).toBeNull();
    expect(within(dialog).queryByRole('status')).toBeNull();
    await user.selectOptions(within(dialog).getByLabelText('Nova categoria'), catLight);
    // O aviso diz o efeito da categoria escolhida, em "fluxo", sem "se houver".
    expect(within(dialog).getByRole('status')).toHaveTextContent(
      'Poste apagado segue outro fluxo (Fluxo padrão): a ocorrência sai de Triagem na Central e recomeça na primeira etapa dele.',
    );
    await user.type(within(dialog).getByLabelText('Justificativa'), 'É problema elétrico');
    await user.click(within(dialog).getByRole('button', { name: 'Reclassificar' }));

    expect(panelReclassify).toHaveBeenCalledWith(tenantId, occurrenceId, {
      categoryId: catLight,
      reason: 'É problema elétrico',
    });
    expect(
      await screen.findByText('Categoria alterada. Novo fluxo iniciado em Triagem.'),
    ).toBeVisible();
  });
});
