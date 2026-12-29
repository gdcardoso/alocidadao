import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type OccurrenceDetail,
  type OccurrenceWorkflow,
  type PanelContext,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { MemoryRouter } from 'react-router';
import type * as PhotoUpload from './photo-upload';
import { putPhoto } from './photo-upload';
import { PointPanel } from './PointPanel';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({
  api: {
    panelOccurrence: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
    panelExecuteWorkflowTransition: vi.fn(),
    panelReclassifyOccurrence: vi.fn(),
    panelCategoryOptions: vi.fn(),
    panelTeams: vi.fn(),
    panelUpload: vi.fn(),
  },
}));

// Compressão e PUT (canvas e XHR não existem no jsdom): o teste controla o envio.
vi.mock('./photo-upload', async (importOriginal) => ({
  ...(await importOriginal<typeof PhotoUpload>()),
  compressPhoto: vi.fn(async (file: Blob) => file),
  putPhoto: vi.fn(),
}));

const panelOccurrence = vi.mocked(api.panelOccurrence);
const panelOccurrenceWorkflow = vi.mocked(api.panelOccurrenceWorkflow);
const panelExecuteTransition = vi.mocked(api.panelExecuteWorkflowTransition);
const panelReclassify = vi.mocked(api.panelReclassifyOccurrence);
const panelCategoryOptions = vi.mocked(api.panelCategoryOptions);
const panelUpload = vi.mocked(api.panelUpload);
const put = vi.mocked(putPhoto);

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
  publication: null,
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
      problem: null,
      answers: [],
      anonymous: false,
      hasRisk: false,
    },
  ],
  cancelledRequests: [],
  fieldReports: [],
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
      toPublicStatus: 'open',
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
      trigger: null,
      actorName: null,
      comment: null,
      visibleToCitizen: false,
      opening: 'citizen',
      route: null,
      photoUrls: [],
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
    expect(screen.getByText('Secretaria: Central 156')).toBeVisible();
    // Onde está, na língua do gestor: nada de "Análise/Campo" na gaveta.
    const card = screen.getByRole('region', { name: 'Andamento no fluxo' });
    expect(within(card).getByText('Com a secretaria')).toBeVisible();
    expect(within(card).queryByText('Análise')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Encaminhar para Obras' }));
    const dialog = await screen.findByRole('dialog', { name: 'Encaminhar para Obras' });
    const confirmBtn = within(dialog).getByRole('button', { name: 'Encaminhar para Obras' });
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
    expect(
      await screen.findByText(
        'Encaminhar para Obras: feito. A ocorrência está na etapa “Parecer de Obras”.',
      ),
    ).toBeVisible();
  });

  describe('foto na transição (#11)', () => {
    const photoKey = `tenants/${tenantId}/transitions/2026/12/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.jpg`;
    const photoWorkflow: OccurrenceWorkflow = {
      ...customWorkflow,
      availableTransitions: customWorkflow.availableTransitions.map((transition) => ({
        ...transition,
        requirements: { ...transition.requirements, photo: true },
      })),
    };
    const file = new File([new Uint8Array([1, 2, 3])], 'buraco.jpg', { type: 'image/jpeg' });

    beforeEach(() => {
      panelOccurrenceWorkflow.mockResolvedValue(photoWorkflow);
      panelUpload.mockResolvedValue({
        key: photoKey,
        url: 'https://storage.test/put',
        headers: {},
      });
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
      URL.createObjectURL = vi.fn(() => 'blob:foto');
      URL.revokeObjectURL = vi.fn();
    });

    async function openDialog() {
      const user = renderPanel();
      await user.click(await screen.findByRole('button', { name: 'Encaminhar para Obras' }));
      const dialog = await screen.findByRole('dialog', { name: 'Encaminhar para Obras' });
      await user.type(within(dialog).getByLabelText('Comentário interno'), 'Vistoria feita');
      return { user, dialog };
    }

    it('com foto exigida, só envia depois do upload e manda a chave', async () => {
      let finish: () => void = () => {};
      put.mockImplementation(
        (_target, _blob, onProgress) =>
          new Promise<void>((resolve) => {
            onProgress(0.5);
            finish = resolve;
          }),
      );
      const { user, dialog } = await openDialog();
      const confirm = within(dialog).getByRole('button', { name: 'Encaminhar para Obras' });
      expect(confirm).toBeDisabled();
      expect(within(dialog).getByText('Anexe ao menos uma foto.')).toBeVisible();

      await user.upload(within(dialog).getByLabelText('Anexar foto'), file);
      expect(await within(dialog).findByLabelText('Enviando foto 1')).toBeVisible();
      expect(within(dialog).getByText('Espere as fotos terminarem de enviar.')).toBeVisible();
      expect(confirm).toBeDisabled();

      await act(async () => finish());
      expect(await within(dialog).findByText('Enviada')).toBeVisible();
      expect(confirm).toBeEnabled();
      await user.click(confirm);
      expect(panelExecuteTransition).toHaveBeenCalledWith(tenantId, occurrenceId, {
        transition: 'encaminhar_obras',
        comment: 'Vistoria feita',
        photoKeys: [photoKey],
      });
    });

    it('erro no upload mostra a mensagem e "Tentar de novo" reenvia', async () => {
      put.mockRejectedValueOnce(new Error('upload_network')).mockResolvedValueOnce(undefined);
      const { user, dialog } = await openDialog();
      await user.upload(within(dialog).getByLabelText('Anexar foto'), file);

      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        'Não foi possível enviar a foto 1.',
      );
      const confirm = within(dialog).getByRole('button', { name: 'Encaminhar para Obras' });
      expect(confirm).toBeDisabled();
      expect(within(dialog).getByText('Envie de novo ou remova a foto que falhou.')).toBeVisible();

      await user.click(within(dialog).getByRole('button', { name: 'Tentar de novo' }));
      expect(await within(dialog).findByText('Enviada')).toBeVisible();
      expect(put).toHaveBeenCalledTimes(2);
      expect(confirm).toBeEnabled();
    });

    it('remover a única foto volta a pedir a foto', async () => {
      put.mockResolvedValue(undefined);
      const { user, dialog } = await openDialog();
      await user.upload(within(dialog).getByLabelText('Anexar foto'), file);
      await within(dialog).findByText('Enviada');
      await user.click(within(dialog).getByRole('button', { name: 'Remover foto 1' }));
      expect(within(dialog).getByText('Anexe ao menos uma foto.')).toBeVisible();
      expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:foto');
    });
  });

  it('a refusal transition opens the reject dialog and sends the reason as the transition', async () => {
    panelOccurrence.mockResolvedValue({
      ...detail,
      status: 'in_progress',
      activeWorkOrder: {
        id: '56565656-5656-4565-8565-565656565656',
        status: 'assigned',
        teamId: '78787878-7878-4787-8787-787878787878',
        teamName: 'Equipe Obras – Centro',
        dueAt: null,
        statusSince: new Date().toISOString(),
        impedimentReason: null,
        managerInstructions: null,
        statusNote: null,
      },
    } as OccurrenceDetail);
    panelOccurrenceWorkflow.mockResolvedValue({
      ...customWorkflow,
      availableTransitions: [
        {
          ...customWorkflow.availableTransitions[0]!,
          id: '90909090-9090-4909-8909-909090909090',
          key: 'indeferir',
          label: 'Indeferir',
          toStepKey: 'indeferida',
          toStepName: 'Indeferida',
          toStepType: 'final',
          toPublicStatus: 'rejected',
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
          visibleToCitizen: true,
        },
        customWorkflow.availableTransitions[0]!,
      ],
    });
    panelExecuteTransition.mockResolvedValue({
      occurrenceId,
      instanceId: customWorkflow.instanceId,
      currentStepId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      currentStepKey: 'indeferida',
      currentStepName: 'Indeferida',
      currentDepartmentId: null,
      stepDueAt: null,
      workOrderId: null,
    });
    const user = renderPanel();
    // Fora da triagem, recusar é exceção: vem depois do que avança, mesmo listado antes.
    const refuse = await screen.findByRole('button', { name: 'Indeferir' });
    // Com a equipe em campo, mudar de etapa é desvio: nenhuma transição é o botão principal, e
    // com Reatribuir e Mudar prazo à vista a outra ida fica na linha de baixo. Um caminho só vira
    // o botão com o nome dele, sem o menu de um item (A267).
    expect(screen.queryByRole('button', { name: 'Outros caminhos' })).toBeNull();
    const other = screen.getByRole('button', { name: 'Encaminhar para Obras' });
    expect(other.compareDocumentPosition(refuse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    await user.click(refuse);
    const dialog = await screen.findByRole('dialog', { name: 'Recusar ocorrência' });
    expect(
      within(dialog).getByText(metaText('Buraco na via · Rua A, 10 · 1 relato')),
    ).toBeVisible();
    await user.type(
      within(dialog).getByLabelText('Motivo para quem relatou'),
      'Trecho é rodovia estadual.',
    );
    expect(
      within(dialog).getByText(
        'A atividade da Equipe Obras – Centro é cancelada, a ocorrência sai das filas e o cidadão vê "Recusada". Não dá para desfazer.',
      ),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Recusar e avisar' }));
    expect(panelExecuteTransition).toHaveBeenCalledWith(tenantId, occurrenceId, {
      transition: 'indeferir',
      reason: 'Trecho é rodovia estadual.',
    });
  });

  it('na triagem, recusar também vai por último, mas com a caixa vermelha', async () => {
    panelOccurrence.mockResolvedValue(detail);
    panelOccurrenceWorkflow.mockResolvedValue({
      ...customWorkflow,
      availableTransitions: [
        {
          ...customWorkflow.availableTransitions[0]!,
          id: '90909090-9090-4909-8909-909090909090',
          key: 'indeferir',
          label: 'Indeferir',
          toStepKey: 'indeferida',
          toStepName: 'Indeferida',
          toStepType: 'final',
          toPublicStatus: 'rejected',
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
          visibleToCitizen: true,
        },
        customWorkflow.availableTransitions[0]!,
      ],
    });
    renderPanel();
    const refuse = await screen.findByRole('button', { name: 'Indeferir' });
    const advance = screen.getByRole('button', { name: 'Encaminhar para Obras' });
    expect(advance.compareDocumentPosition(refuse) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(refuse.className).toMatch(/danger-outline|dangerOutline/);
  });

  it('a transition with a reason asks only for it and says where the occurrence goes', async () => {
    panelOccurrenceWorkflow.mockResolvedValue({
      ...customWorkflow,
      availableTransitions: [
        {
          ...customWorkflow.availableTransitions[0]!,
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
          visibleToCitizen: true,
        },
      ],
    });
    const user = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Encaminhar para Obras' }));
    const dialog = await screen.findByRole('dialog', { name: 'Encaminhar para Obras' });
    expect(within(dialog).getByLabelText('Motivo para quem relatou')).toBeVisible();
    expect(within(dialog).queryByLabelText(/Observação|Comentário/)).not.toBeInTheDocument();
    // Desativado, o rodapé diz o que falta; preenchido, diz o efeito.
    expect(within(dialog).getByText('Escreva o motivo.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Motivo para quem relatou'), 'ok');
    expect(within(dialog).getByText('Escreva pelo menos 3 caracteres no motivo.')).toBeVisible();
    await user.type(within(dialog).getByLabelText('Motivo para quem relatou'), ' sim');
    expect(
      within(dialog).getByText(
        'A ocorrência vai para Parecer de Obras (Obras); o cidadão continua vendo "Aberta" e recebe o texto.',
      ),
    ).toBeVisible();
    expect(within(dialog).queryByText(/Destino:/)).not.toBeInTheDocument();
  });

  it('a transition to a field step picks the team in cards with the suggested one marked', async () => {
    const teamA = 'abababab-abab-4bab-8bab-abababababab';
    const teamB = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
    vi.mocked(api.panelTeams).mockResolvedValue({
      suggestedTeamId: teamA,
      defaultDueDate: '2099-01-10',
      departmentName: 'Obras',
      items: [
        {
          id: teamA,
          name: 'Obras · Centro',
          activeAgentCount: 2,
          openWorkOrderCount: 3,
          baseDistanceM: 900,
        },
        {
          id: teamB,
          name: 'Obras · Norte',
          activeAgentCount: 0,
          openWorkOrderCount: 0,
          baseDistanceM: 5000,
        },
      ],
    });
    panelOccurrenceWorkflow.mockResolvedValue({
      ...customWorkflow,
      availableTransitions: [
        {
          ...customWorkflow.availableTransitions[0]!,
          label: 'Enviar para campo',
          toStepType: 'field',
          toStepSlaDays: 4,
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, team: true },
        },
      ],
    });
    panelExecuteTransition.mockResolvedValue({
      occurrenceId,
      instanceId: customWorkflow.instanceId,
      currentStepId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      currentStepKey: 'parecer_obras',
      currentStepName: 'Parecer de Obras',
      currentDepartmentId: null,
      stepDueAt: null,
      workOrderId: null,
    });
    const user = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Enviar para campo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Enviar para campo' });
    expect(await within(dialog).findByRole('radio', { name: /Obras · Centro/ })).toBeChecked();
    expect(within(dialog).getByRole('radio', { name: /Sem agente ativo/ })).not.toBeChecked();
    // Dia antes de hoje não se escolhe no calendário.
    await user.click(within(dialog).getByRole('button', { name: /^Abrir calendário/ }));
    const days = screen.getByRole('grid').querySelectorAll('[data-date]');
    const today = screen.getByRole('grid').querySelector('[aria-current="date"]');
    if (today && today !== days[0]) {
      expect(days[0]).toHaveAttribute('aria-disabled', 'true');
    }
    await user.keyboard('{Escape}');
    expect(within(dialog).getByText('(4 dias)')).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Enviar para campo' }));
    expect(panelExecuteTransition).toHaveBeenCalledWith(
      tenantId,
      occurrenceId,
      expect.objectContaining({ transition: 'encaminhar_obras', teamId: teamA }),
    );
  });

  it('a field step needs a team even when the workflow does not ask for one, so the occurrence never lands there without an activity', async () => {
    const norte = 'cdcdcdcd-cdcd-4dcd-8dcd-cdcdcdcdcdcd';
    vi.mocked(api.panelTeams).mockResolvedValue({
      suggestedTeamId: null,
      defaultDueDate: '2099-01-10',
      departmentName: 'Obras',
      items: [
        {
          id: norte,
          name: 'Obras · Norte',
          activeAgentCount: 0,
          openWorkOrderCount: 0,
          baseDistanceM: 5000,
        },
      ],
    });
    panelOccurrenceWorkflow.mockResolvedValue({
      ...customWorkflow,
      availableTransitions: [
        {
          ...customWorkflow.availableTransitions[0]!,
          label: 'Enviar para campo',
          toStepType: 'field',
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
        },
      ],
    });
    const user = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Enviar para campo' }));
    const dialog = await screen.findByRole('dialog', { name: 'Enviar para campo' });
    // A única equipe não tem agente: não vem marcada, e sem ela não dá para enviar.
    const only = await within(dialog).findByRole('radio', { name: /Obras · Norte/ });
    expect(only).not.toBeChecked();
    expect(within(dialog).getByText('Escolha a equipe.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Enviar para campo' })).toBeDisabled();
    await user.click(only);
    // Sem agente ativo: o botão e o efeito dizem que ninguém recebe agora (A316).
    expect(
      within(dialog).getByRole('button', { name: 'Enviar para campo mesmo assim' }),
    ).toBeEnabled();
    expect(
      within(dialog).getByText(
        metaText(
          /a equipe Obras · Norte fica com a atividade, que só chega quando um agente entrar no app/,
        ),
      ),
    ).toBeInTheDocument();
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
    await user.selectOptions(within(dialog).getByLabelText('Nova atividade'), catLight);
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
      await screen.findByText('Atividade alterada. Novo fluxo iniciado em Triagem.'),
    ).toBeVisible();
  });
});
