import { ApiError } from '@alocidadao/api-client';
import type {
  ImpedimentDetail,
  PanelContext,
  TeamOptionsResponse,
  WorkQueueItem,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import type * as PhotoUpload from '../occurrence/photo-upload';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { ImpedimentsPage } from './ImpedimentsPage';

vi.mock('../api', () => ({
  api: {
    panelImpediments: vi.fn(),
    panelImpediment: vi.fn(),
    panelTeams: vi.fn(),
    panelReassign: vi.fn(),
    panelReschedule: vi.fn(),
    panelReject: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
    panelExecuteWorkflowTransition: vi.fn(),
    panelUpload: vi.fn(),
  },
}));

// O upload real (canvas e XHR) fica fora: a foto "comprimida" é o próprio arquivo e o PUT resolve.
vi.mock('../occurrence/photo-upload', async (importOriginal) => ({
  ...(await importOriginal<typeof PhotoUpload>()),
  compressPhoto: vi.fn(async (file: Blob) => file),
  putPhoto: vi.fn(async () => {}),
}));

const panelImpediments = vi.mocked(api.panelImpediments);
const panelOccurrenceWorkflow = vi.mocked(api.panelOccurrenceWorkflow);
const panelExecuteWorkflowTransition = vi.mocked(api.panelExecuteWorkflowTransition);
const panelImpediment = vi.mocked(api.panelImpediment);
const panelTeams = vi.mocked(api.panelTeams);
const panelReassign = vi.mocked(api.panelReassign);
const panelReschedule = vi.mocked(api.panelReschedule);
const panelReject = vi.mocked(api.panelReject);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const holeId = '11111111-1111-4111-8111-111111111111';
const lampId = '22222222-2222-4222-8222-222222222222';
const currentTeam = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const teamPav = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const teamSul = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 - 60_000).toISOString();

const hole: WorkQueueItem = {
  workOrderId: holeId,
  occurrenceId: 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  protocol: '2026-000101',
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  address: 'Rua das Flores, 120',
  departmentName: 'Obras',
  teamName: 'Centro',
  statusSince: hoursAgo(3),
  openedAt: hoursAgo(3),
  dueAt: null,
  impedimentReason: 'missing_material',
  hasRisk: false,
};
const lamp: WorkQueueItem = {
  ...hole,
  workOrderId: lampId,
  occurrenceId: 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  categoryName: 'Iluminação',
  address: 'Av. Brasil, 1450',
  statusSince: hoursAgo(26),
  openedAt: hoursAgo(26),
  dueAt: null,
  impedimentReason: null,
};

function detail(item: WorkQueueItem, extra: Partial<ImpedimentDetail> = {}): ImpedimentDetail {
  return {
    workOrderId: item.workOrderId,
    occurrenceId: item.occurrenceId,
    status: 'impeded',
    categoryName: item.categoryName,
    icon: item.icon,
    iconGroup: item.iconGroup,
    categoryId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    departmentName: item.departmentName,
    defaultDeadlineDays: 5,
    address: item.address,
    teamId: currentTeam,
    teamName: item.teamName,
    agentName: 'João Pereira',
    eventAt: '2026-10-22T12:10:00.000Z',
    distanceM: 8,
    activeRequestCount: 6,
    managerInstructions: 'Levar a massa fria.',
    citizenReports: [
      {
        protocol: '2026-000040',
        description: 'Buraco enorme na frente da escola.',
        createdAt: '2026-10-20T12:00:00.000Z',
        photoUrl: null,
        problem: null,
        answers: [],
        anonymous: false,
      },
    ],
    reason: item.impedimentReason,
    note: 'Buraco maior que o previsto.',
    photoUrl: 'https://x/p.jpg',
    ...extra,
  };
}

const teamsResponse: TeamOptionsResponse = {
  suggestedTeamId: teamPav,
  defaultDueDate: '2099-01-10',
  departmentName: 'Obras',
  items: [
    {
      id: currentTeam,
      name: 'Centro',
      activeAgentCount: 1,
      openWorkOrderCount: 1,
      baseDistanceM: 500,
    },
    {
      id: teamPav,
      name: 'Pavimentação',
      activeAgentCount: 3,
      openWorkOrderCount: 4,
      baseDistanceM: 1100,
    },
    { id: teamSul, name: 'Sul', activeAgentCount: 2, openWorkOrderCount: 7, baseDistanceM: null },
  ],
};

function renderPage() {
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
          <ToastProvider>
            <MemoryRouter initialEntries={['/impedimentos']}>
              <ImpedimentsPage />
            </MemoryRouter>
          </ToastProvider>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup() };
}

beforeEach(() => {
  vi.resetAllMocks();
  panelImpediments.mockResolvedValue({ total: 2, items: [hole, lamp] });
  panelImpediment.mockImplementation(async (_tenant, id) =>
    id === holeId ? detail(hole) : detail(lamp, { photoUrl: null, note: null }),
  );
  panelTeams.mockResolvedValue(teamsResponse);
  panelReassign.mockResolvedValue({ workOrderId: holeId, status: 'cancelled' });
  panelReschedule.mockResolvedValue({ workOrderId: holeId, status: 'assigned' });
  panelReject.mockResolvedValue(undefined);
  // Sem fluxo (ocorrência antiga): as três opções de sempre.
  panelOccurrenceWorkflow.mockRejectedValue(new ApiError(404, { code: 'workflow_not_found' }));
});

/** Botão do rodapé: o rótulo diz o passo escolhido ("Reatribuir à equipe Sul", "Recusar ocorrência"…). */
const confirm = () =>
  screen.getByRole('button', {
    name: /^(Confirmar próximo passo|Reatribuir$|Reatribuir à |Reatribuir mesmo assim|Reagendar$|Reagendar para |Recusar ocorrência|Devolver para triagem|Pendente da concessionária)/,
  });

describe('ImpedimentsPage', () => {
  it('mostra a abertura no cartão e ordena pelo seletor (#49)', async () => {
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    expect(panelImpediments).toHaveBeenLastCalledWith(tenantId, { sort: 'opened', order: 'desc' });
    expect(screen.getAllByText(/ · há 3 h$/).length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'opened-asc');
    await waitFor(() =>
      expect(panelImpediments).toHaveBeenLastCalledWith(tenantId, { sort: 'opened', order: 'asc' }),
    );
  });

  it('impediment card shows the reason badge', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    expect(screen.getAllByText('Falta material ou equipamento').length).toBeGreaterThan(0);
    expect(screen.getByText('Outro motivo')).toBeInTheDocument();
    expect(
      screen.getByText(
        '2 atividades das suas secretarias que a equipe não conseguiu resolver. Decida o próximo passo.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Registrado em 22 out, 09:10')).toBeInTheDocument();
    expect(screen.getByText('Quem relatou vê: Em atendimento')).toBeInTheDocument();
    expect(screen.getByText('Buraco maior que o previsto.')).toBeInTheDocument();
  });

  it('empty details and empty queue use the texts', async () => {
    panelImpediments.mockResolvedValue({ total: 1, items: [lamp] });
    renderPage();
    expect(
      await screen.findByText(
        '1 atividade das suas secretarias que a equipe não conseguiu resolver. Decida o próximo passo.',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByText('O agente não escreveu detalhes.')).toBeInTheDocument();
  });

  it('empty queue shows the empty text', async () => {
    panelImpediments.mockResolvedValue({ total: 0, items: [] });
    renderPage();
    expect(await screen.findByRole('heading', { name: 'Tudo em dia' })).toBeInTheDocument();
    expect(screen.getByText('Nenhum impedimento.')).toBeInTheDocument();
  });

  it('the footer note takes you to the options while none is marked', async () => {
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    const link = await screen.findByRole('button', { name: 'Escolha o próximo passo.' });
    // Nada marcado é o próximo passo, não erro: o atalho vem em cinza.
    expect(link.className).toMatch(/quiet/);
    await user.click(link);
    expect(screen.getAllByRole('radio')[0]).toHaveFocus();
  });

  it('marking an option shows its effect before filling it in', async () => {
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    // Recusar: o peso aparece antes de escrever; o que falta fica sob o campo.
    await user.click(await screen.findByRole('radio', { name: /^Recusar/ }));
    expect(
      await screen.findByText(
        'A atividade da equipe Centro é cancelada, a ocorrência sai das filas e os cidadãos veem "Recusada". Não dá para desfazer.',
      ),
    ).toBeInTheDocument();
    expect(confirm()).toHaveAccessibleDescription('Escreva o motivo para quem relatou.');
    // O botão desativado não recebe foco: o campo também diz o que falta.
    expect(screen.getByLabelText('Motivo para quem relatou')).toHaveAccessibleDescription(
      /Escreva o motivo para quem relatou\.$/,
    );
    expect(
      screen.queryByRole('button', { name: 'Escreva o motivo para quem relatou.' }),
    ).toBeNull();
    // Reagendar já diz quem continua com a atividade.
    await user.click(screen.getByRole('radio', { name: /Reagendar com a mesma equipe/ }));
    expect(
      await screen.findByText(
        'A equipe Centro continua com a atividade e vê o novo prazo combinado.',
      ),
    ).toBeInTheDocument();
  });

  it('confirm stays disabled until an option is complete and the footer says what is missing', async () => {
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    for (const radio of await screen.findAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(confirm()).toBeDisabled();
    expect(await screen.findByText('Escolha o próximo passo.')).toBeInTheDocument();

    await user.click(screen.getByRole('radio', { name: /^Recusar/ }));
    expect(confirm()).toBeDisabled();
    expect(await screen.findByText('Escreva o motivo para quem relatou.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Motivo para quem relatou'), 'curto');
    expect(confirm()).toBeDisabled();
    expect(
      await screen.findByText('Escreva pelo menos 10 caracteres no motivo.'),
    ).toBeInTheDocument();
    await user.type(screen.getByLabelText('Motivo para quem relatou'), ' o suficiente');
    expect(confirm()).toBeEnabled();
    expect(screen.queryByText(/Escreva pelo menos/)).not.toBeInTheDocument();
  });

  it('reassign does not preselect a team without an active agent', async () => {
    panelTeams.mockResolvedValue({
      ...teamsResponse,
      items: teamsResponse.items.map((team) => ({ ...team, activeAgentCount: 0 })),
    });
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Reatribuir a outra equipe/ }));
    const group = await screen.findByRole('radiogroup', { name: 'Equipe' });
    const sul = within(group).getByRole('radio', { name: /Sul.*Sem agente ativo/ });
    for (const radio of within(group).getAllByRole('radio')) expect(radio).not.toBeChecked();
    expect(confirm()).toBeDisabled();
    // O que falta fica sob a lista de equipes (o campo que resolve), não no fim do cartão.
    expect(within(group).getByText('Escolha a equipe.')).toBeInTheDocument();
    expect(group).toHaveAccessibleDescription('Escolha a equipe.');
    await user.click(sul);
    // Sem agente ativo: o botão diz que é "mesmo assim" e o rodapé, quando a atividade chega.
    expect(confirm()).toHaveAccessibleName('Reatribuir mesmo assim');
    expect(
      screen.getByText(
        /, que não tem agente ativo: a atividade só chega quando um agente entrar no app\./,
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/A nova equipe recebe/)).not.toBeInTheDocument();
  });

  it('reassign lists the other teams of the department and sends team, date and instructions', async () => {
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Reatribuir a outra equipe/ }));

    // Cartões como no Atribuir: a equipe atual (Centro) fica de fora; agentes e distância.
    const group = await screen.findByRole('radiogroup', { name: 'Equipe' });
    const names = within(group)
      .getAllByRole('radio')
      .map((radio) => radio.closest('label')?.textContent ?? '');
    expect(names).toHaveLength(2);
    expect(names[0]).toMatch(/^Pavimentação.*3 agentes.*base a 1,1 km/);
    expect(names[1]).toMatch(/^Sul.*2 agentes/);
    const instructions = screen.getByLabelText('Instruções para o agente');
    // Começa vazio, como na gaveta: as instruções atuais vêm só pelo botão.
    expect(instructions).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Usar as instruções atuais' }));
    expect(instructions).toHaveValue('Levar a massa fria.');
    expect(screen.getByLabelText('Novo prazo combinado')).toHaveValue('10/01/2099');
    await user.click(within(group).getByRole('radio', { name: /^Sul/ }));
    await user.clear(instructions);
    await user.type(instructions, 'Levar rolo.');
    expect(confirm()).toHaveAccessibleName('Reatribuir à equipe Sul');
    expect(
      screen.getByText('A atividade sai da equipe Centro e a equipe Sul recebe um aviso.'),
    ).toBeInTheDocument();
    await user.click(confirm());

    await waitFor(() =>
      expect(panelReassign).toHaveBeenCalledWith(tenantId, holeId, {
        teamId: teamSul,
        dueDate: '2099-01-10',
        instructions: 'Levar rolo.',
        expectedStatus: 'impeded',
      }),
    );
    expect(await screen.findByText('Reatribuída à equipe Sul.')).toBeInTheDocument();
  });

  it('reassign without other teams shows the empty text', async () => {
    panelTeams.mockResolvedValue({ ...teamsResponse, items: [teamsResponse.items[0]!] });
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Reatribuir a outra equipe/ }));
    expect(await screen.findByRole('link', { name: 'Equipes e agentes' })).toHaveAttribute(
      'href',
      '/equipes',
    );
    // Uma mensagem só: sem "Escolha a equipe." quando não há equipe para escolher.
    expect(screen.getAllByText(/Nenhuma outra equipe na secretaria “Obras”/)).toHaveLength(1);
    expect(screen.getByText('Não dá para reatribuir.')).toBeInTheDocument();
    expect(screen.queryByText('Escolha a equipe.')).not.toBeInTheDocument();
    // O rodapé diz por que não dá, no lugar do efeito ("vai para a equipe que você escolher").
    expect(screen.queryByText(/a equipe que você escolher/)).not.toBeInTheDocument();
    expect(confirm()).toBeDisabled();
    expect(confirm()).toHaveAccessibleDescription(
      'Não dá para reatribuir. Nenhuma outra equipe na secretaria “Obras”. Cadastre uma em Equipes e agentes.',
    );
  });

  it('reassign when the teams fail to load says so in the footer and offers to try again', async () => {
    panelTeams.mockRejectedValueOnce(new ApiError(500, { code: 'internal' }));
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Reatribuir a outra equipe/ }));
    expect(await screen.findByText('Não dá para reatribuir.')).toBeInTheDocument();
    expect(screen.getByText('As equipes não carregaram.')).toBeInTheDocument();
    expect(screen.queryByText(/a equipe que você escolher/)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('radiogroup', { name: 'Equipe' })).toBeInTheDocument();
  });

  it('reschedule sends the new date and shows the notice', async () => {
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Reagendar com a mesma equipe/ }));
    const date = await screen.findByLabelText('Novo prazo combinado');
    await waitFor(() => expect(date).toHaveValue('10/01/2099'));
    // O rodapé diz quem fica com a atividade, como no Mudar prazo da gaveta.
    expect(
      screen.getByText('A equipe Centro continua com a atividade e vê o novo prazo combinado.'),
    ).toBeInTheDocument();
    await user.click(confirm());

    await waitFor(() =>
      expect(panelReschedule).toHaveBeenCalledWith(tenantId, holeId, {
        dueDate: '2099-01-10',
        expectedStatus: 'impeded',
      }),
    );
    expect(await screen.findByText('Reagendada para 10 jan 2099.')).toBeInTheDocument();
  });

  it('reject from impediment sends the reason and shows the notice', async () => {
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    // Quem recusa vê o que os cidadãos relataram.
    expect(screen.getByRole('heading', { name: 'O que o cidadão relatou' })).toBeInTheDocument();
    expect(screen.getByText('Buraco enorme na frente da escola.')).toBeInTheDocument();
    await user.click(await screen.findByRole('radio', { name: /^Recusar/ }));
    expect(screen.getByText('Os 6 cidadãos que relataram recebem este texto.')).toBeInTheDocument();
    await user.type(screen.getByLabelText('Motivo para quem relatou'), '  Não é da prefeitura.  ');
    expect(confirm()).toHaveAccessibleName('Recusar ocorrência');
    await user.click(confirm());
    // Chega ao cidadão e não tem volta: confirma mostrando o motivo.
    const dialog = await screen.findByRole('dialog', { name: 'Recusar ocorrência' });
    expect(within(dialog).getByText('Não é da prefeitura.')).toBeInTheDocument();
    // A mesma frase de efeito do diálogo de recusa da gaveta e da Revisão.
    expect(
      within(dialog).getByText(
        /A atividade da equipe Centro é cancelada, a ocorrência sai das filas e os cidadãos veem "Recusada"\. Não dá para desfazer\.$/,
      ),
    ).toBeInTheDocument();
    expect(panelReject).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Recusar e avisar' }));

    await waitFor(() =>
      expect(panelReject).toHaveBeenCalledWith(tenantId, hole.occurrenceId, {
        reason: 'Não é da prefeitura.',
      }),
    );
    expect(await screen.findByText('Ocorrência recusada.')).toBeInTheDocument();
  });

  it('409 shows the changed notice and reloads the queue', async () => {
    panelReschedule.mockRejectedValue(new ApiError(409, { code: 'work_order_unavailable' }));
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Reagendar com a mesma equipe/ }));
    await waitFor(() =>
      expect(screen.getByLabelText('Novo prazo combinado')).toHaveValue('10/01/2099'),
    );
    panelImpediments.mockResolvedValue({ total: 1, items: [lamp] });
    await user.click(confirm());
    expect(await screen.findByText('Esta atividade mudou. Atualizamos o painel.')).toBeVisible();
    await waitFor(() => expect(panelImpediments).toHaveBeenCalledTimes(2));
  });

  it('options come from the workflow: another transition gets a generic card', async () => {
    panelOccurrenceWorkflow.mockResolvedValue({
      availableTransitions: [
        transition('reagendar', 'Reagendar', { dueDate: true }),
        transition('devolver_triagem', 'Devolver para triagem', { comment: true }, 'Triagem'),
        transition('recusar', 'Recusar', { reason: true }),
      ],
    } as unknown as Awaited<ReturnType<typeof api.panelOccurrenceWorkflow>>);
    panelExecuteWorkflowTransition.mockResolvedValue(
      {} as Awaited<ReturnType<typeof api.panelExecuteWorkflowTransition>>,
    );
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    // A ordem e a lista são as do fluxo: sem "Reatribuir", com "Devolver para triagem".
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      expect.stringMatching(/^Reagendar com a mesma equipe/),
      expect.stringMatching(/^Devolver para triagemLeva para Triagem/),
      expect.stringMatching(/^RecusarVocê escreve/),
    ]);
    await user.click(screen.getByRole('radio', { name: /Devolver para triagem/ }));
    expect(confirm()).toBeDisabled();
    // Os mesmos campos do diálogo da gaveta: o comentário é interno.
    expect(screen.getByLabelText('Comentário interno')).toHaveAccessibleDescription(
      /Fica no histórico, para quem cuida da próxima etapa\. Escreva o comentário\.$/,
    );
    await user.type(screen.getByLabelText('Comentário interno'), 'Não é buraco, é rede de água');
    // Fora do campo, a atividade é cancelada: o rodapé diz isso antes de confirmar.
    expect(
      screen.getByText('A atividade da equipe Centro é cancelada e a ocorrência vai para Triagem.'),
    ).toBeInTheDocument();
    await user.click(confirm());
    await waitFor(() =>
      expect(panelExecuteWorkflowTransition).toHaveBeenCalledWith(tenantId, hole.occurrenceId, {
        transition: 'devolver_triagem',
        comment: 'Não é buraco, é rede de água',
      }),
    );
  });

  it('vazamento de água ou esgoto põe a pendência da concessionária primeiro, como Sugerido (#14)', async () => {
    panelImpediment.mockImplementation(async () => detail(hole, { reason: 'utility_leak' }));
    const pending = {
      ...transition(
        'pendente_concessionaria',
        'Pendente da concessionária',
        {},
        'Pendente (concessionária)',
      ),
      toPublicStatus: 'pending_utility',
      visibleToCitizen: true,
    };
    panelOccurrenceWorkflow.mockResolvedValue({
      availableTransitions: [
        transition('reagendar', 'Reagendar', { dueDate: true }),
        transition('recusar', 'Recusar', { reason: true }),
        pending,
      ],
    } as unknown as Awaited<ReturnType<typeof api.panelOccurrenceWorkflow>>);
    panelExecuteWorkflowTransition.mockResolvedValue(
      {} as Awaited<ReturnType<typeof api.panelExecuteWorkflowTransition>>,
    );
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    const radios = await screen.findAllByRole('radio');
    expect(radios.map((radio) => radio.closest('label')?.textContent)).toEqual([
      expect.stringMatching(/^Pendente da concessionária, SugeridoLeva para Pendente/),
      expect.stringMatching(/^Reagendar com a mesma equipe/),
      expect.stringMatching(/^RecusarVocê escreve/),
    ]);
    // Nada vem marcado: o gestor confirma.
    expect(radios.every((radio) => !(radio as HTMLInputElement).checked)).toBe(true);
    await user.click(screen.getByRole('radio', { name: /Pendente da concessionária/ }));
    // A observação é opcional e chega a quem relatou.
    await user.type(
      screen.getByLabelText('Observação para quem relatou'),
      'Protocolo aberto na concessionária',
    );
    expect(
      screen.getByText(
        /A atividade da equipe Centro é cancelada e a ocorrência vai para Pendente \(concessionária\); os cidadãos passam a ver "Pendente \(concessionária\)"/,
      ),
    ).toBeInTheDocument();
    await user.click(confirm());
    await waitFor(() =>
      expect(panelExecuteWorkflowTransition).toHaveBeenCalledWith(tenantId, hole.occurrenceId, {
        transition: 'pendente_concessionaria',
        comment: 'Protocolo aberto na concessionária',
      }),
    );
  });

  it('com mais de 3 caminhos, 2 ficam à vista e o resto vem em "Mostrar outros"', async () => {
    panelOccurrenceWorkflow.mockResolvedValue({
      availableTransitions: [
        transition('reatribuir', 'Reatribuir', {}),
        transition('reagendar', 'Mudar prazo', {}),
        transition('devolver_triagem', 'Devolver para triagem', {}),
        transition('recusar', 'Recusar', { reason: true }),
      ],
    } as unknown as Awaited<ReturnType<typeof api.panelOccurrenceWorkflow>>);
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    expect(await screen.findAllByRole('radio')).toHaveLength(2);
    await user.click(screen.getByRole('button', { name: 'Mostrar outros 2 caminhos' }));
    const radios = screen.getAllByRole('radio');
    expect(radios).toHaveLength(4);
    expect(radios.at(-1)!.closest('label')?.textContent).toMatch(/^Recusar/);
  });

  it('com outro motivo, a pendência segue o fluxo, sem Sugerido, e Recusar vai por último', async () => {
    panelOccurrenceWorkflow.mockResolvedValue({
      availableTransitions: [
        transition('recusar', 'Recusar', { reason: true }),
        {
          ...transition('pendente_concessionaria', 'Pendente da concessionária', {}),
          toPublicStatus: 'pending_utility',
        },
      ],
    } as unknown as Awaited<ReturnType<typeof api.panelOccurrenceWorkflow>>);
    renderPage();
    await screen.findByText('Próximo passo');
    const radios = await screen.findAllByRole('radio');
    expect(radios[0]!.closest('label')?.textContent).toMatch(/^Pendente da concessionáriaLeva/);
    expect(radios.at(-1)!.closest('label')?.textContent).toMatch(/^Recusar/);
    expect(screen.queryByText('Sugerido')).not.toBeInTheDocument();
  });

  it('a transição do fluxo que exige foto aparece e só confirma com a foto (#11, BUG-03)', async () => {
    const photoKey = 'tenants/t/transitions/2026/12/foto.jpg';
    vi.mocked(api.panelUpload).mockResolvedValue({
      key: photoKey,
      url: 'https://storage.test/put',
      headers: {},
    });
    URL.createObjectURL = vi.fn(() => 'blob:foto');
    URL.revokeObjectURL = vi.fn();
    panelOccurrenceWorkflow.mockResolvedValue({
      availableTransitions: [
        transition('reagendar', 'Reagendar', { dueDate: true }),
        transition(
          'devolver_triagem',
          'Devolver para triagem',
          { comment: true, photo: true },
          'Triagem',
        ),
      ],
    } as unknown as Awaited<ReturnType<typeof api.panelOccurrenceWorkflow>>);
    panelExecuteWorkflowTransition.mockResolvedValue(
      {} as Awaited<ReturnType<typeof api.panelExecuteWorkflowTransition>>,
    );
    const { user } = renderPage();
    await screen.findByText('Próximo passo');
    await user.click(await screen.findByRole('radio', { name: /Devolver para triagem/ }));
    await user.type(screen.getByLabelText('Comentário interno'), 'Carro saiu, dá para avaliar');

    // Sem foto: não confirma, e o campo diz o que falta.
    expect(confirm()).toBeDisabled();
    expect(screen.getByLabelText('Anexar foto')).toHaveAccessibleDescription(
      /Anexe ao menos uma foto\.$/,
    );

    await user.upload(
      screen.getByLabelText('Anexar foto'),
      new File([new Uint8Array([1, 2, 3])], 'local.jpg', { type: 'image/jpeg' }),
    );
    expect(await screen.findByText('Enviada')).toBeInTheDocument();
    await waitFor(() => expect(confirm()).toBeEnabled());
    await user.click(confirm());
    await waitFor(() =>
      expect(panelExecuteWorkflowTransition).toHaveBeenCalledWith(tenantId, hole.occurrenceId, {
        transition: 'devolver_triagem',
        comment: 'Carro saiu, dá para avaliar',
        photoKeys: [photoKey],
      }),
    );
  });
});

function transition(
  key: string,
  label: string,
  requirements: Partial<Record<'comment' | 'reason' | 'team' | 'dueDate' | 'photo', boolean>>,
  toStepName = 'Execução',
) {
  return {
    id: key,
    key,
    label,
    toStepId: key,
    toStepKey: key,
    toStepName,
    toStepType: 'review',
    toPublicStatus: null,
    toStepSlaDays: null,
    toDepartmentId: null,
    toDepartmentName: null,
    requirements: {
      comment: false,
      reason: false,
      team: false,
      dueDate: false,
      photo: false,
      ...requirements,
    },
    visibleToCitizen: false,
  };
}
