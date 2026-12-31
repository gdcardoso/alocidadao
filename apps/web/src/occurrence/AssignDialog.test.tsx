import { ApiError } from '@alocidadao/api-client';
import { MemoryRouter } from 'react-router';
import type { OccurrenceDetail, PanelContext, TeamOptionsResponse } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { AssignDialog } from './AssignDialog';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({ api: { panelTeams: vi.fn(), panelAssign: vi.fn() } }));
const panelTeams = vi.mocked(api.panelTeams);
const panelAssign = vi.mocked(api.panelAssign);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const occurrenceId = '11111111-1111-4111-8111-111111111111';
const teamA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const teamB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const teamC = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

const occurrence = {
  id: occurrenceId,
  category: { name: 'Buraco na via', defaultDeadlineDays: 5, departmentName: 'Obras' },
  address: 'Rua das Flores, 120',
  requestCount: 6,
} as unknown as OccurrenceDetail;

const teamsResponse: TeamOptionsResponse = {
  suggestedTeamId: teamA,
  defaultDueDate: '2099-01-10',
  departmentName: 'Obras',
  items: [
    {
      id: teamA,
      name: 'Obras · Centro',
      activeAgentCount: 3,
      openWorkOrderCount: 4,
      baseDistanceM: 1100,
    },
    {
      id: teamB,
      name: 'Obras · Zona Norte',
      activeAgentCount: 2,
      openWorkOrderCount: 7,
      baseDistanceM: 6400,
    },
    {
      id: teamC,
      name: 'Sem base',
      activeAgentCount: 1,
      openWorkOrderCount: 1,
      baseDistanceM: null,
    },
  ],
};

function renderDialog(reassign?: Parameters<typeof AssignDialog>[0]['reassign']) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onClose = vi.fn();
  const onAssigned = vi.fn();
  render(
    <MemoryRouter>
      <QueryClientProvider client={queryClient}>
        <SessionProvider session={session}>
          <PanelValueContext.Provider
            value={{ tenantId, context, counts: undefined, support: null }}
          >
            <ToastProvider>
              <AssignDialog
                occurrence={occurrence}
                reassign={reassign}
                onClose={onClose}
                onAssigned={onAssigned}
              />
            </ToastProvider>
          </PanelValueContext.Provider>
        </SessionProvider>
      </QueryClientProvider>
    </MemoryRouter>,
  );
  return { onClose, onAssigned, user: userEvent.setup() };
}

beforeEach(() => {
  vi.resetAllMocks();
  panelTeams.mockResolvedValue(teamsResponse);
});

describe('assign dialog', () => {
  it('the "suggested" help shows only while the date is the suggested one', async () => {
    renderDialog();
    // Aparece quando a data sugerida chega com as equipes.
    expect(
      await screen.findByText('Sugerido pelo prazo da etapa, contado a partir de hoje.'),
    ).toBeInTheDocument();
    const date = screen.getByLabelText('Prazo combinado');
    fireEvent.change(date, { target: { value: '01/02/2099' } });
    expect(
      screen.queryByText('Sugerido pelo prazo da etapa, contado a partir de hoje.'),
    ).not.toBeInTheDocument();
  });

  it('reassign offers the current instructions without filling them in by itself', async () => {
    const { user } = renderDialog({
      workOrderId: '99999999-9999-4999-8999-999999999999',
      status: 'assigned',
      teamId: teamC,
      teamName: 'Sem base',
      instructions: 'Isolar a faixa antes de começar.',
    });
    const field = await screen.findByLabelText('Instruções para o agente');
    // Começa vazio: copiar é de propósito.
    expect(field).toHaveValue('');
    await user.click(screen.getByRole('button', { name: 'Usar as instruções atuais' }));
    expect(field).toHaveValue('Isolar a faixa antes de começar.');
    // O botão sai: o foco vai para o campo (não cai na página) e o leitor de tela ouve o que houve.
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.getByText('Instruções atuais copiadas.')).toBeInTheDocument();
    // Já copiadas, o botão sai.
    expect(
      screen.queryByRole('button', { name: 'Usar as instruções atuais' }),
    ).not.toBeInTheDocument();
  });

  it('nearest team with base comes selected with the suggested badge', async () => {
    renderDialog();
    expect(await screen.findByRole('radio', { name: /Obras · Centro/ })).toBeChecked();
    expect(screen.getByRole('radio', { name: /Obras · Zona Norte/ })).not.toBeChecked();
    expect(screen.getByText('Sugerida: mais próxima')).toBeInTheDocument();
    expect(
      screen.getByText(metaText('3 agentes ativos · 4 atividades abertas · base a 1,1 km')),
    ).toBeInTheDocument();
    expect(
      screen.getByText(metaText('Buraco na via · Rua das Flores, 120 · 6 relatos')),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Sugerido pelo prazo da etapa, contado a partir de hoje.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Prazo combinado')).toHaveValue('10/01/2099');
    expect(screen.getByRole('button', { name: 'Atribuir' })).toBeEnabled();
  });

  it('when the teams arrive, focus goes to the marked team, not the date', async () => {
    renderDialog();
    const suggested = await screen.findByRole('radio', { name: /Obras · Centro/ });
    expect(suggested).toHaveFocus();
  });

  it('does not steal focus once the person has moved it', async () => {
    let resolve: (value: TeamOptionsResponse) => void = () => undefined;
    panelTeams.mockReturnValue(new Promise((r) => (resolve = r)));
    const { user } = renderDialog();
    await user.tab();
    const moved = document.activeElement;
    resolve(teamsResponse);
    await screen.findByRole('radio', { name: /Obras · Centro/ });
    expect(document.activeElement).toBe(moved);
  });

  it('no team in the department disables assign with the message', async () => {
    panelTeams.mockResolvedValue({ ...teamsResponse, suggestedTeamId: null, items: [] });
    renderDialog();
    // Uma mensagem só, com o caminho como link; o rodapé diz por que não dá.
    expect(await screen.findByRole('link', { name: 'Equipes e agentes' })).toHaveAttribute(
      'href',
      '/equipes',
    );
    // O motivo fica no grupo, uma vez; o rodapé diz só a consequência, e o botão lê os dois.
    expect(screen.getByText('Não dá para atribuir.')).toBeInTheDocument();
    expect(screen.queryByText('Escolha a equipe.')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Atribuir' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Atribuir' })).toHaveAccessibleDescription(
      'Não dá para atribuir. Nenhuma equipe na secretaria “Obras”. Cadastre uma em Equipes e agentes.',
    );
  });

  it('the Equipes e agentes link asks before discarding written instructions', async () => {
    panelTeams.mockResolvedValue({ ...teamsResponse, suggestedTeamId: null, items: [] });
    const { user, onClose } = renderDialog();
    await user.type(screen.getByLabelText('Instruções para o agente'), 'Levar cones');
    await user.click(await screen.findByRole('link', { name: 'Equipes e agentes' }));
    // Com texto escrito, a pergunta vem antes de sair; continuar mantém o texto.
    expect(screen.getByText('Descartar o que você escreveu?')).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Continuar escrevendo' }));
    expect(screen.getByLabelText('Instruções para o agente')).toHaveValue('Levar cones');
    // Descartar fecha o diálogo e segue o link.
    await user.click(screen.getByRole('link', { name: 'Equipes e agentes' }));
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(onClose).toHaveBeenCalled();
  });

  it('when the teams fail to load the footer says so and offers to try again', async () => {
    panelTeams.mockRejectedValueOnce(new ApiError(500, { code: 'internal' }));
    panelTeams.mockResolvedValueOnce(teamsResponse);
    const { user } = renderDialog();
    expect(await screen.findByText('Não dá para atribuir.')).toBeInTheDocument();
    expect(screen.getByText('As equipes não carregaram.')).toBeInTheDocument();
    expect(screen.queryByText('Carregando as equipes…')).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('radio', { name: /Obras · Centro/ })).toBeInTheDocument();
  });

  it('team without an active agent warns that nobody receives the activity', async () => {
    panelTeams.mockResolvedValue({
      ...teamsResponse,
      items: teamsResponse.items.map((team) =>
        team.id === teamA ? { ...team, activeAgentCount: 0 } : team,
      ),
    });
    const { user } = renderDialog();
    // A sugerida não tem agente: vem por último, com o selo no cartão, e não vem marcada.
    const idle = await screen.findByRole('radio', { name: /Sem agente ativo/ });
    expect(idle).not.toBeChecked();
    expect(screen.getByRole('radio', { name: /Obras · Zona Norte/ })).toBeChecked();
    const radios = screen.getAllByRole('radio');
    expect(radios[radios.length - 1]).toBe(idle);
    expect(screen.queryByText(/só chega quando um agente entrar/)).not.toBeInTheDocument();
    // Marcada de propósito: um aviso só, no rodapé (o selo está no cartão e o botão diz "mesmo
    // assim"); o botão continua liberado (aviso, não bloqueio).
    await user.click(idle);
    expect(screen.getAllByText(/só chega quando um agente entrar no app/)).toHaveLength(1);
    expect(screen.queryByText(/Esta equipe não tem agente ativo/)).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Atribuir mesmo assim' })).toBeEnabled();
  });

  it('a single team without an active agent is not marked: the person picks it on purpose', async () => {
    panelTeams.mockResolvedValue({
      ...teamsResponse,
      suggestedTeamId: null,
      items: [{ ...teamsResponse.items[1]!, activeAgentCount: 0 }],
    });
    const { user } = renderDialog();
    // Sem agente, nem a única vem marcada: o rodapé diz o que falta.
    const only = await screen.findByRole('radio', { name: /Obras · Zona Norte/ });
    expect(only).not.toBeChecked();
    expect(screen.getByText('Escolha a equipe.')).toBeInTheDocument();
    // O efeito já está no rodapé; o que falta fica sob as equipes e é lido no grupo e no botão.
    expect(
      screen.getByText(
        'A equipe que você escolher recebe a atividade e os cidadãos passam a ver "Em atendimento".',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: 'Equipe' })).toHaveAccessibleDescription(
      'Escolha a equipe.',
    );
    expect(screen.getByRole('button', { name: 'Atribuir' })).toHaveAccessibleDescription(
      'Escolha a equipe.',
    );
    // Marcada de propósito: o botão diz "mesmo assim".
    await user.click(only);
    expect(screen.getByRole('button', { name: 'Atribuir mesmo assim' })).toBeEnabled();
    // O rodapé diz o que acontece de fato, sem prometer aviso à equipe.
    expect(
      screen.getByText(
        metaText(
          'A equipe Obras · Zona Norte fica com a atividade, mas ela só chega quando um agente entrar no app; os cidadãos passam a ver "Em atendimento".',
        ),
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/recebe um aviso/)).not.toBeInTheDocument();
  });

  it('reassigning to a team without an active agent says the activity waits for an agent', async () => {
    panelTeams.mockResolvedValue({
      ...teamsResponse,
      suggestedTeamId: null,
      items: [{ ...teamsResponse.items[1]!, activeAgentCount: 0 }],
    });
    const { user } = renderDialog({
      workOrderId: '99999999-9999-4999-8999-999999999999',
      status: 'assigned',
      teamId: teamC,
      teamName: 'Sem base',
      instructions: null,
    });
    await user.click(await screen.findByRole('radio', { name: /Obras · Zona Norte/ }));
    expect(
      screen.getByText(
        metaText(
          'A atividade sai da equipe Sem base e vai para a equipe Obras · Zona Norte, que não tem agente ativo: a atividade só chega quando um agente entrar no app.',
        ),
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Reatribuir mesmo assim' })).toBeEnabled();
  });

  it('with no team chosen the team group says what is missing', async () => {
    panelTeams.mockResolvedValue({
      ...teamsResponse,
      suggestedTeamId: null,
      items: teamsResponse.items.map((team) => ({ ...team, activeAgentCount: 0 })),
    });
    renderDialog();
    expect(await screen.findByText('Escolha a equipe.')).toBeInTheDocument();
  });

  it('assign sends team, date and trimmed instructions and shows the notice', async () => {
    panelAssign.mockResolvedValue({ occurrenceId, workOrderId: 'w' });
    const { user, onAssigned } = renderDialog();
    await user.click(await screen.findByRole('radio', { name: /Obras · Zona Norte/ }));
    await user.type(screen.getByLabelText('Instruções para o agente'), '  Levar cones  ');
    await user.click(screen.getByRole('button', { name: 'Atribuir' }));
    expect(panelAssign).toHaveBeenCalledWith(tenantId, occurrenceId, {
      teamId: teamB,
      dueDate: '2099-01-10',
      instructions: 'Levar cones',
    });
    expect(
      await screen.findByText(metaText('Atribuída à equipe Obras · Zona Norte.')),
    ).toBeInTheDocument();
    expect(onAssigned).toHaveBeenCalled();
  });

  it('blank instructions are sent as null', async () => {
    panelAssign.mockResolvedValue({ occurrenceId, workOrderId: 'w' });
    const { user } = renderDialog();
    await screen.findByRole('radio', { name: /Obras · Centro/ });
    await user.click(screen.getByRole('button', { name: 'Atribuir' }));
    expect(panelAssign).toHaveBeenCalledWith(
      tenantId,
      occurrenceId,
      expect.objectContaining({ teamId: teamA, instructions: null }),
    );
  });

  it.each(['team_not_eligible', 'due_date_in_past'])(
    '%s says the occurrence was not assigned and keeps the dialog open',
    async (code) => {
      panelAssign.mockRejectedValue(new ApiError(422, { code }));
      const { user, onClose, onAssigned } = renderDialog();
      await screen.findByRole('radio', { name: /Obras · Centro/ });
      await user.click(screen.getByRole('button', { name: 'Atribuir' }));
      expect(
        await screen.findByText('A ocorrência não foi atribuída. Tente de novo.'),
      ).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      expect(onClose).not.toHaveBeenCalled();
      expect(onAssigned).not.toHaveBeenCalled();
    },
  );

  it('409 occurrence_unavailable shows the notice and closes', async () => {
    panelAssign.mockRejectedValue(new ApiError(409, { code: 'occurrence_unavailable' }));
    const { user, onClose } = renderDialog();
    await screen.findByRole('radio', { name: /Obras · Centro/ });
    await user.click(screen.getByRole('button', { name: 'Atribuir' }));
    expect(
      await screen.findByText('Esta ocorrência mudou. Atualizamos o painel.'),
    ).toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
  });

  it('409 merge_suggestion_pending fecha, avisa e recarrega a ocorrência (#50)', async () => {
    panelAssign.mockRejectedValue(new ApiError(409, { code: 'merge_suggestion_pending' }));
    const { user, onClose } = renderDialog();
    await screen.findByRole('radio', { name: /Obras · Centro/ });
    await user.click(screen.getByRole('button', { name: 'Atribuir' }));
    expect(
      await screen.findByText('Há um relato parecido sem decisão. Decida antes de atribuir.'),
    ).toBeInTheDocument();
    expect(onClose).toHaveBeenCalled();
  });
});
