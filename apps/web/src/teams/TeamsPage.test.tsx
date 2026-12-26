import { ApiError } from '@alocidadao/api-client';
import type { AgentRow, PanelContext, TeamSummary } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { TeamsPage } from './TeamsPage';
import { metaText } from '../test/meta-text';
import { supportPhrase } from '../support/support-contact';

vi.mock('../api', () => ({
  api: {
    publicAgentApp: vi.fn(),
    panelTeamsList: vi.fn(),
    panelCreateTeam: vi.fn(),
    panelUpdateTeam: vi.fn(),
    panelAgents: vi.fn(),
    panelAddAgent: vi.fn(),
    panelUpdateAgent: vi.fn(),
    panelResendAgentInvite: vi.fn(),
    panelDepartments: vi.fn(),
    panelDeactivateTeam: vi.fn(),
    panelReactivateTeam: vi.fn(),
    panelTeamEvents: vi.fn(),
    panelTeamActiveWork: vi.fn(),
    panelGeocode: vi.fn(),
  },
}));
// O MapLibre precisa de WebGL: o mapa vira um botão que "clica" num ponto fixo.
vi.mock('./BasePickerMap', () => ({
  BasePickerMap: (props: {
    value: { lat: number; lng: number } | null;
    onPick: (point: { lat: number; lng: number }) => void;
  }) => (
    <div>
      <button type="button" onClick={() => props.onPick({ lat: -23.5, lng: -46.6 })}>
        mapa
      </button>
      <output data-testid="map-value">
        {props.value ? `${props.value.lat},${props.value.lng}` : 'nenhum'}
      </output>
    </div>
  ),
}));

const teamsList = vi.mocked(api.panelTeamsList);
const createTeam = vi.mocked(api.panelCreateTeam);
const updateTeam = vi.mocked(api.panelUpdateTeam);
const agentsList = vi.mocked(api.panelAgents);
const addAgent = vi.mocked(api.panelAddAgent);
const updateAgent = vi.mocked(api.panelUpdateAgent);
const resendInvite = vi.mocked(api.panelResendAgentInvite);
const departments = vi.mocked(api.panelDepartments);
const deactivateTeam = vi.mocked(api.panelDeactivateTeam);
const reactivateTeam = vi.mocked(api.panelReactivateTeam);
const geocode = vi.mocked(api.panelGeocode);
const teamEvents = vi.mocked(api.panelTeamEvents);
const activeWork = vi.mocked(api.panelTeamActiveWork);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const deptObras = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const teamA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const teamB = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function team(overrides: Partial<TeamSummary>): TeamSummary {
  return {
    id: teamA,
    name: 'Obras · Centro',
    departmentId: deptObras,
    departmentName: 'Obras',
    baseAddress: 'Rua do Paço, 50',
    baseLocation: { lat: -23.55, lng: -46.63 },
    agentCount: 3,
    activeAgentCount: 2,
    openWorkOrderCount: 4,
    active: true,
    deactivatedAt: null,
    ...overrides,
  };
}

const teams: TeamSummary[] = [
  team({}),
  team({
    id: teamB,
    name: 'Obras · Zona Norte',
    baseAddress: null,
    baseLocation: null,
    agentCount: 1,
    activeAgentCount: 1,
    openWorkOrderCount: 1,
  }),
];

function agent(overrides: Partial<AgentRow>): AgentRow {
  return {
    userId: '11111111-1111-4111-8111-111111111111',
    name: 'João Pereira',
    phone: '+5511988771020',
    email: 'joao@goiania.go.gov.br',
    status: 'active',
    lastActiveAt: '2026-10-20T15:00:00Z',
    teams: [{ id: teamA, name: 'Obras · Centro', inScope: true }],
    ...overrides,
  };
}

const joao = agent({});
const marcos = agent({
  userId: '22222222-2222-4222-8222-222222222222',
  name: 'Marcos Lima',
  phone: '+5511966558899',
  email: null,
  status: 'invited',
  lastActiveAt: null,
});
const carla = agent({
  userId: '33333333-3333-4333-8333-333333333333',
  name: 'Carla Dias',
  phone: '+5511955443322',
  status: 'inactive',
});

function renderPage(
  role: PanelContext['role'] = 'manager',
  path = '/equipes',
  tenantStatus: PanelContext['tenant']['status'] = 'active',
) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const context: PanelContext = {
    tenant: { id: tenantId, displayName: 'Prefeitura', status: tenantStatus, bounds: null },
    user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos' },
    role,
    departments: [],
  };
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <PanelValueContext.Provider value={{ tenantId, context, counts: undefined, support: null }}>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <TeamsPage />
            </MemoryRouter>
          </ToastProvider>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  // A contagem da lista pode estar velha: sem atividade de fato, segue a confirmação.
  activeWork.mockResolvedValue({ count: 0, items: [] });
  vi.mocked(api.publicAgentApp).mockResolvedValue({
    androidUrl: 'https://homolog.test/app/alocidadao-homolog.apk',
    androidIsApk: true,
  });
  teamsList.mockResolvedValue({ items: teams, activeAgentCount: 3 });
  agentsList.mockResolvedValue({ items: [joao, marcos, carla] });
  teamEvents.mockResolvedValue({ items: [] });
  departments.mockResolvedValue({
    items: [
      {
        id: deptObras,
        name: 'Obras',
        kind: 'regular',
        active: true,
        description: null,
        categoryCount: 1,
        teamCount: 2,
        managerCount: 1,
      },
      {
        id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
        name: 'Limpeza Urbana',
        kind: 'regular',
        active: true,
        description: null,
        categoryCount: 1,
        teamCount: 0,
        managerCount: 0,
      },
    ],
  });
});

describe('TeamsPage', () => {
  it('teams list shows counts in the singular and opens the first team', async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Equipes e agentes', level: 1 }),
    ).toBeVisible();
    expect(await screen.findByText(metaText('2 equipes · 3 agentes ativos'))).toBeInTheDocument();
    // Quem pode receber conta à parte: 2 dos 3 estão ativos.
    expect(
      screen.getByText(metaText('Obras · 2 de 3 agentes ativos · 4 atividades abertas')),
    ).toBeInTheDocument();
    expect(
      screen.getByText(metaText('Obras · 1 agente ativo · 1 atividade aberta')),
    ).toBeInTheDocument();
    expect(screen.queryByText('Sem agente ativo')).not.toBeInTheDocument();
    expect(
      await screen.findByText(metaText('Secretaria: Obras · base: Rua do Paço, 50')),
    ).toBeInTheDocument();
    expect(agentsList).toHaveBeenCalledWith(tenantId, teamA);
    const rows = await screen.findAllByRole('row');
    // cabeçalho, ativo, convidado, desativado no fim
    expect(within(rows[1]!).getByText('João Pereira')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('(11) 98877-1020')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Convidado')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('nunca entrou')).toBeInTheDocument();
    expect(within(rows[3]!).getByText('Desativado')).toBeInTheDocument();
    expect(screen.queryByText('Em aberto')).not.toBeInTheDocument();
  });

  it('selecting another team shows it without base', async () => {
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: /Obras · Zona Norte/ }));
    expect(await screen.findByText(metaText('Secretaria: Obras · sem base'))).toBeInTheDocument();
    expect(agentsList).toHaveBeenLastCalledWith(tenantId, teamB);
  });

  it('"Localizar no mapa" turns the address into the base point, or says it found nothing', async () => {
    geocode.mockResolvedValueOnce({ result: null });
    geocode.mockResolvedValueOnce({
      result: { lat: -23.51, lng: -46.61, label: 'Rua B, Centro, São Paulo' },
    });
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Nova equipe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova equipe' });
    const locate = within(dialog).getByRole('button', { name: 'Localizar no mapa' });
    expect(locate).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Endereço da base'), 'Rua B, 2');
    await user.click(locate);
    expect(geocode).toHaveBeenLastCalledWith(tenantId, 'Rua B, 2');
    expect(await within(dialog).findByText(/^Não achamos este endereço/)).toBeInTheDocument();
    expect(within(dialog).getByTestId('map-value')).toHaveTextContent('nenhum');
    await user.click(locate);
    expect(
      await within(dialog).findByText(/^Ponto marcado em: Rua B, Centro, São Paulo\./),
    ).toBeInTheDocument();
    expect(within(dialog).getByTestId('map-value')).toHaveTextContent('-23.51,-46.61');
  });

  it('a new address that is not found takes the old found point off the map (A250)', async () => {
    geocode.mockResolvedValueOnce({
      result: { lat: -23.51, lng: -46.61, label: 'Rua B, Centro, São Paulo' },
    });
    geocode.mockResolvedValueOnce({ result: null });
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Nova equipe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova equipe' });
    const address = within(dialog).getByLabelText('Endereço da base');
    const locate = within(dialog).getByRole('button', { name: 'Localizar no mapa' });
    // Desativado, diz por quê (A274).
    expect(locate).toHaveAccessibleDescription(/^Escreva o endereço para localizar/);
    await user.type(address, 'Rua B, 2');
    await user.click(locate);
    expect(within(dialog).getByTestId('map-value')).toHaveTextContent('-23.51,-46.61');

    await user.clear(address);
    await user.type(address, 'Rua Inexistente, 9');
    expect(within(dialog).getByText(/^O ponto no mapa é do endereço anterior/)).toBeInTheDocument();
    await user.click(locate);
    expect(
      await within(dialog).findByText(
        'Não achamos este endereço no município. O ponto do endereço anterior saiu do mapa. Marque o ponto clicando no mapa.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByTestId('map-value')).toHaveTextContent('nenhum');
  });

  it('team dialog shows the department only on create and saves the base', async () => {
    createTeam.mockResolvedValue(
      team({ id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Nova' }),
    );
    updateTeam.mockResolvedValue(team({}));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Nova equipe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova equipe' });
    const saveButton = within(dialog).getByRole('button', { name: 'Salvar' });
    expect(saveButton).toHaveAccessibleDescription('Escreva o nome da equipe.');
    await user.type(within(dialog).getByLabelText('Nome'), 'Limpeza · Sul');
    expect(saveButton).toHaveAccessibleDescription('Escolha a secretaria.');
    await user.selectOptions(await within(dialog).findByLabelText('Secretaria'), 'Limpeza Urbana');
    await user.type(within(dialog).getByLabelText('Endereço da base'), 'Rua A, 1');
    await user.click(within(dialog).getByRole('button', { name: 'mapa' }));
    expect(within(dialog).getByTestId('map-value')).toHaveTextContent('-23.5,-46.6');
    await user.click(within(dialog).getByRole('button', { name: 'Remover ponto' }));
    expect(within(dialog).getByTestId('map-value')).toHaveTextContent('nenhum');
    await user.click(within(dialog).getByRole('button', { name: 'mapa' }));
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(createTeam).toHaveBeenCalledWith(tenantId, {
      name: 'Limpeza · Sul',
      departmentId: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
      baseAddress: 'Rua A, 1',
      baseLocation: { lat: -23.5, lng: -46.6 },
    });
    expect(await screen.findByText('Equipe criada.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Editar' }));
    const edit = await screen.findByRole('dialog', { name: 'Editar equipe' });
    // Na edição, a secretaria vira escolha (#23), começando na atual.
    expect(within(edit).getByLabelText('Secretaria')).toHaveValue(deptObras);
    expect(within(edit).getByTestId('map-value')).toHaveTextContent('-23.55,-46.63');
    await user.click(within(edit).getByRole('button', { name: 'Salvar' }));
    expect(updateTeam).toHaveBeenCalledWith(tenantId, teamA, {
      name: 'Obras · Centro',
      baseAddress: 'Rua do Paço, 50',
      baseLocation: { lat: -23.55, lng: -46.63 },
    });
    expect(await screen.findByText('Equipe salva.')).toBeInTheDocument();
  });

  it('repeated team name shows the field error', async () => {
    updateTeam.mockRejectedValue(new ApiError(409, { code: 'team_name_taken' }));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar equipe' });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText('Já existe uma equipe com este nome.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Nome')).toBeInvalid();
  });

  it('add agent converts the mask and warns when the agent is already in another team', async () => {
    addAgent.mockRejectedValueOnce(new ApiError(409, { code: 'agent_already_in_team' }));
    addAgent.mockResolvedValueOnce(
      agent({
        name: 'Ana Souza',
        teams: [
          { id: teamA, name: 'Obras · Centro', inScope: true },
          { id: teamB, name: 'Obras · Zona Norte', inScope: true },
        ],
      }),
    );
    addAgent.mockResolvedValueOnce(agent({ name: 'Bia Reis' }));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    // O botão desativado diz o que falta, um campo por vez.
    const addButton = within(dialog).getByRole('button', { name: 'Adicionar' });
    expect(addButton).toHaveAccessibleDescription('Escreva o nome.');
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana');
    expect(addButton).toHaveAccessibleDescription('Informe o celular.');
    expect(within(dialog).getByText('Informe o celular.').className).toMatch(/quiet/);
    await user.type(within(dialog).getByLabelText('Celular'), '1198');
    expect(addButton).toHaveAccessibleDescription('Complete o celular: DDD e número.');
    // Digitando, ainda cinza: o âmbar espera a pessoa sair do campo com o número incompleto.
    const partial = () => within(dialog).getByText('Complete o celular: DDD e número.');
    expect(partial().className).toMatch(/quiet/);
    await user.tab();
    expect(partial().className).not.toMatch(/quiet/);
    await user.type(within(dialog).getByLabelText('Celular'), '8771020');
    expect(within(dialog).getByLabelText('Celular')).toHaveValue('(11) 98877-1020');
    expect(addButton).toBeDisabled();
    expect(addButton).toHaveAccessibleDescription('Informe o e-mail.');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(addAgent).toHaveBeenCalledWith(tenantId, teamA, {
      name: 'Ana',
      phone: '+5511988771020',
      email: 'ana@goiania.go.gov.br',
    });
    expect(
      await within(dialog).findByText('Este agente já está nesta equipe.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(
      await screen.findByText(
        metaText(
          'Ana Souza já fazia parte da equipe Obras · Zona Norte e agora também está em Obras · Centro.',
        ),
      ),
    ).toBeInTheDocument();

    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const again = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(again).getByLabelText('Nome'), 'Bia');
    await user.type(within(again).getByLabelText('Celular'), '11977771020');
    await user.type(within(again).getByLabelText('E-mail'), 'bia@goiania.go.gov.br');
    await user.click(within(again).getByRole('button', { name: 'Adicionar' }));
    expect(
      await screen.findByText(
        'Bia Reis adicionado à equipe. O convite com o link do app foi por e-mail.',
      ),
    ).toBeInTheDocument();
    // O aviso de agente novo traz o atalho para copiar o link do app.
    expect(screen.getAllByRole('button', { name: 'Copiar link' })).toHaveLength(2);
  });

  it('add agent who is inactive with teams out of scope shows who can reactivate', async () => {
    addAgent.mockRejectedValueOnce(new ApiError(409, { code: 'agent_out_of_scope' }));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana');
    await user.type(within(dialog).getByLabelText('Celular'), '11988771020');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Só o admin da prefeitura pode desativá-lo ou reativá-lo.',
    );
  });

  it('add agent with another email on the account shows the masked email', async () => {
    addAgent.mockRejectedValueOnce(
      new ApiError(409, { code: 'email_mismatch', maskedEmail: 'm•••@goiania.go.gov.br' }),
    );
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana');
    await user.type(within(dialog).getByLabelText('Celular'), '11988771020');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(
      await within(dialog).findByText(
        'Esta pessoa já tem outro e-mail cadastrado (m•••@goiania.go.gov.br). Use esse e-mail.',
      ),
    ).toBeInTheDocument();
  });

  it('add agent with an email of an account with another phone says to check the phone', async () => {
    addAgent.mockRejectedValueOnce(new ApiError(409, { code: 'email_in_use' }));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana');
    await user.type(within(dialog).getByLabelText('Celular'), '11988771020');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(
      await within(dialog).findByText(
        'Este e-mail já está cadastrado no sistema, em outra conta. Confira o celular ou use outro e-mail.',
      ),
    ).toBeInTheDocument();
  });

  it.each([
    [
      'email_in_other_account',
      'Este celular e este e-mail estão em contas diferentes no sistema. Confira os dois ou use outro e-mail.',
    ],
    [
      'email_without_phone',
      'Este e-mail é de uma conta sem celular. A pessoa precisa entrar uma vez no app Alô Cidadão com o celular dela e este e-mail; depois, adicione de novo.',
    ],
    [
      'own_account_without_phone',
      'Sua conta ainda não tem celular. Entre uma vez no app Alô Cidadão com o seu celular e este e-mail (o app confirma os dois por código); depois, adicione-se de novo.',
    ],
    ['staff_email_not_allowed', 'Este e-mail é de alguém da equipe Alô Cidadão. Use outro e-mail.'],
  ])('add agent refused with %s explains it on the email field', async (code, message) => {
    addAgent.mockRejectedValueOnce(new ApiError(409, { code }));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana');
    await user.type(within(dialog).getByLabelText('Celular'), '11988771020');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    const error = await within(dialog).findByText(message);
    expect(within(dialog).getByLabelText('E-mail')).toHaveAccessibleDescription(
      expect.stringContaining(message),
    );
    expect(error).toBeInTheDocument();
  });

  it('resend invite is offered only with an email and not to inactive agents', async () => {
    const user = renderPage();
    await screen.findByText('Marcos Lima');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    expect(screen.getByRole('menuitem', { name: 'Reenviar convite' })).toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Trocar e-mail' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Ações de Marcos Lima' }));
    expect(screen.queryByRole('menuitem', { name: 'Reenviar convite' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Trocar e-mail' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Ações de Carla Dias' }));
    expect(screen.queryByRole('menuitem', { name: 'Reenviar convite' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Trocar e-mail' })).not.toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Trocar número' })).not.toBeInTheDocument();
  });

  it('a ação comum da situação fica à vista na linha: desativado reativa; ativo não tem', async () => {
    renderPage();
    await screen.findByText('Marcos Lima');
    // Marcos (convidado) não tem e-mail: sem reenvio, nada à vista.
    expect(screen.queryByRole('button', { name: 'Reenviar convite: Marcos Lima' })).toBeNull();
    expect(screen.queryByRole('button', { name: /: João Pereira$/ })).toBeNull();
    expect(screen.getByRole('button', { name: 'Reativar: Carla Dias' })).toBeInTheDocument();
  });

  it('resend invite is hidden while the tenant is still onboarding', async () => {
    const user = renderPage('manager', '/equipes', 'onboarding');
    await screen.findByText('Marcos Lima');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    expect(screen.queryByRole('menuitem', { name: 'Reenviar convite' })).not.toBeInTheDocument();
    expect(screen.getByRole('menuitem', { name: 'Trocar e-mail' })).toBeInTheDocument();
  });

  it('resend invite toasts the masked email, then shows the wait and the inactive tenant message', async () => {
    resendInvite.mockResolvedValueOnce({ maskedEmail: 'm•••@goiania.go.gov.br' });
    resendInvite.mockRejectedValueOnce(
      new ApiError(429, { code: 'rate_limited', retryAfterSeconds: 30 }),
    );
    resendInvite.mockRejectedValueOnce(new ApiError(409, { code: 'tenant_not_active' }));
    const user = renderPage();
    await screen.findByText('Marcos Lima');
    const resend = async () => {
      await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
      await user.click(screen.getByRole('menuitem', { name: 'Reenviar convite' }));
    };
    await resend();
    expect(resendInvite).toHaveBeenCalledWith(tenantId, joao.userId);
    expect(
      await screen.findByText('Convite reenviado para m•••@goiania.go.gov.br.'),
    ).toBeInTheDocument();
    await resend();
    expect(await screen.findByText('Aguarde 30 s para reenviar o convite.')).toBeInTheDocument();
    await resend();
    expect(
      await screen.findByText('O convite do agente é enviado quando a prefeitura for ativada.'),
    ).toBeInTheDocument();
  });

  it('change email waits for a different address before saving', async () => {
    const user = renderPage();
    await screen.findByText('João Pereira');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    await user.click(screen.getByRole('menuitem', { name: 'Trocar e-mail' }));
    const dialog = await screen.findByRole('dialog', { name: 'Trocar e-mail' });
    const save = within(dialog).getByRole('button', { name: 'Salvar' });
    // Abre com o e-mail de hoje: salvar igual não seria troca.
    expect(save).toBeDisabled();
    expect(save).toHaveAccessibleDescription('Escreva o novo e-mail.');
    const field = within(dialog).getByLabelText('E-mail');
    await user.clear(field);
    await user.type(field, 'JOAO@goiania.go.gov.br');
    expect(save).toBeDisabled();
    await user.type(field, 'x');
    expect(save).toBeEnabled();
  });

  it('change email saves the new address and shows the not allowed message', async () => {
    updateAgent.mockRejectedValueOnce(new ApiError(409, { code: 'email_change_not_allowed' }));
    updateAgent.mockResolvedValueOnce(joao);
    const user = renderPage();
    await screen.findByText('Marcos Lima');
    await user.click(screen.getByRole('button', { name: 'Ações de Marcos Lima' }));
    await user.click(screen.getByRole('menuitem', { name: 'Trocar e-mail' }));
    const dialog = await screen.findByRole('dialog', { name: 'Trocar e-mail' });
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toHaveAccessibleDescription(
      'Informe o e-mail.',
    );
    await user.type(within(dialog).getByLabelText('E-mail'), 'novo@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(updateAgent).toHaveBeenCalledWith(tenantId, marcos.userId, {
      action: 'change_email',
      email: 'novo@goiania.go.gov.br',
    });
    expect(
      await within(dialog).findByText(
        `O e-mail desta pessoa só pode ser trocado por ${supportPhrase()}.`,
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('E-mail trocado.')).toBeInTheDocument();
  });

  it('staff_account_not_allowed on agent shows the staff phone message', async () => {
    addAgent.mockRejectedValueOnce(new ApiError(409, { code: 'staff_account_not_allowed' }));
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana');
    await user.type(within(dialog).getByLabelText('Celular'), '11988771020');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(
      await within(dialog).findByText(
        'Este número é de alguém da equipe Alô Cidadão. Use outro número.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Celular')).toHaveAttribute('aria-invalid', 'true');
  });

  it('change phone is only offered to agents who never signed in', async () => {
    updateAgent.mockResolvedValue(marcos);
    const user = renderPage();
    await screen.findByText('Marcos Lima');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    expect(screen.queryByRole('menuitem', { name: 'Trocar número' })).not.toBeInTheDocument();
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Ações de Marcos Lima' }));
    await user.click(screen.getByRole('menuitem', { name: 'Trocar número' }));
    const dialog = await screen.findByRole('dialog', { name: 'Trocar número' });
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toHaveAccessibleDescription(
      'Informe o celular.',
    );
    await user.type(within(dialog).getByLabelText('Novo celular'), '11977776666');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(updateAgent).toHaveBeenCalledWith(tenantId, marcos.userId, {
      action: 'change_phone',
      phone: '+5511977776666',
    });
    expect(await screen.findByText('Número trocado.')).toBeInTheDocument();
  });

  it('change phone refused by the database shows the profile notice', async () => {
    updateAgent.mockRejectedValue(new ApiError(409, { code: 'phone_change_not_allowed' }));
    const user = renderPage();
    await screen.findByText('Marcos Lima');
    await user.click(screen.getByRole('button', { name: 'Ações de Marcos Lima' }));
    await user.click(screen.getByRole('menuitem', { name: 'Trocar número' }));
    const dialog = await screen.findByRole('dialog', { name: 'Trocar número' });
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toHaveAccessibleDescription(
      'Informe o celular.',
    );
    await user.type(within(dialog).getByLabelText('Novo celular'), '11977776666');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText(
        'Não dá para trocar o número deste agente pelo painel. Ele troca no Perfil do app.',
      ),
    ).toBeInTheDocument();
  });

  it('add to another team offers only the teams the agent is not in', async () => {
    updateAgent.mockResolvedValue(joao);
    const user = renderPage();
    await screen.findByText('João Pereira');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    expect(
      screen.queryByRole('menuitem', { name: 'Remover desta equipe' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Adicionar a outra equipe' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar a outra equipe' });
    const options = within(within(dialog).getByLabelText('Equipe')).getAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Selecione',
      'Obras · Zona Norte',
    ]);
    // Sem equipe, o botão desativado diz o que falta.
    expect(within(dialog).getByRole('button', { name: 'Adicionar' })).toHaveAccessibleDescription(
      'Escolha a equipe.',
    );
    await user.selectOptions(within(dialog).getByLabelText('Equipe'), 'Obras · Zona Norte');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(updateAgent).toHaveBeenCalledWith(tenantId, joao.userId, {
      action: 'add_team',
      teamId: teamB,
    });
    expect(
      await screen.findByText(
        metaText('João Pereira agora também está na equipe Obras · Zona Norte.'),
      ),
    ).toBeInTheDocument();
  });

  it('an agent in two teams shows the other and can be removed from this one', async () => {
    const shared = agent({
      teams: [
        { id: teamA, name: 'Obras · Centro', inScope: true },
        { id: teamB, name: 'Obras · Zona Norte', inScope: true },
      ],
    });
    agentsList.mockResolvedValue({ items: [shared] });
    updateAgent.mockRejectedValueOnce(new ApiError(409, { code: 'agent_last_team' }));
    updateAgent.mockResolvedValueOnce(joao);
    const user = renderPage();
    expect(await screen.findByText(metaText('também em: Obras · Zona Norte'))).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    expect(
      screen.queryByRole('menuitem', { name: 'Adicionar a outra equipe' }),
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('menuitem', { name: 'Remover desta equipe' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Remover João Pereira da equipe Obras · Centro?',
    });
    expect(
      within(dialog).getByText(
        metaText(
          'João Pereira deixa de ver as atividades da equipe Obras · Centro e continua na equipe Obras · Zona Norte.',
        ),
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Remover' }));
    expect(updateAgent).toHaveBeenCalledWith(tenantId, joao.userId, {
      action: 'remove_team',
      teamId: teamA,
    });
    expect(
      await screen.findByText(
        metaText(
          'Obras · Centro é a única equipe de João Pereira. Para tirá-lo do app, use "Desativar".',
        ),
      ),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    await user.click(screen.getByRole('menuitem', { name: 'Remover desta equipe' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Remover' }),
    );
    expect(
      await screen.findByText(metaText('João Pereira removido da equipe Obras · Centro.')),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desativar' }));
    expect(
      within(await screen.findByRole('dialog')).getByText(
        metaText(
          'João Pereira deixa de ver as atividades no app em todas as equipes (Obras · Centro, Obras · Zona Norte). Dá para reativar depois.',
        ),
      ),
    ).toBeInTheDocument();
  });

  it('an agent with a team out of scope cannot be deactivated here', async () => {
    agentsList.mockResolvedValue({
      items: [
        agent({
          teams: [
            { id: teamA, name: 'Obras · Centro', inScope: true },
            { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', name: 'Luz', inScope: false },
          ],
        }),
      ],
    });
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Ações de João Pereira' }));
    expect(screen.getByRole('menuitem', { name: 'Remover desta equipe' })).toBeInTheDocument();
    expect(screen.queryByRole('menuitem', { name: 'Desativar' })).not.toBeInTheDocument();
  });

  it('staff_account_not_allowed and agent_out_of_scope on reactivate show their messages', async () => {
    updateAgent.mockRejectedValueOnce(new ApiError(409, { code: 'staff_account_not_allowed' }));
    updateAgent.mockRejectedValueOnce(new ApiError(409, { code: 'agent_out_of_scope' }));
    const user = renderPage();
    await screen.findByText('Carla Dias');
    await user.click(screen.getByRole('button', { name: 'Ações de Carla Dias' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reativar' }));
    expect(
      await screen.findByText('Este número é de alguém da equipe Alô Cidadão. Use outro número.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Ações de Carla Dias' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reativar' }));
    expect(
      await screen.findByText(/Só o admin da prefeitura pode desativá-lo ou reativá-lo\./),
    ).toBeInTheDocument();
  });

  it('deactivate asks for confirmation and reactivate does not', async () => {
    updateAgent.mockResolvedValue(joao);
    const user = renderPage();
    await screen.findByText('João Pereira');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desativar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Desativar João Pereira?' });
    expect(
      within(dialog).getByText(
        'João Pereira deixa de ver as atividades no app. Dá para reativar depois.',
      ),
    ).toBeInTheDocument();
    expect(updateAgent).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Desativar' }));
    expect(updateAgent).toHaveBeenCalledWith(tenantId, joao.userId, { action: 'deactivate' });
    expect(await screen.findByText('Acesso de João Pereira desativado.')).toBeInTheDocument();

    updateAgent.mockClear();
    await user.click(screen.getByRole('button', { name: 'Ações de Carla Dias' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reativar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(updateAgent).toHaveBeenCalledWith(tenantId, carla.userId, { action: 'reactivate' });
    expect(await screen.findByText('Acesso de Carla Dias reativado.')).toBeInTheDocument();
  });

  it('gestores tab is hidden for the manager', async () => {
    renderPage('manager');
    await screen.findByText(metaText('Secretaria: Obras · base: Rua do Paço, 50'));
    expect(screen.getByRole('link', { name: 'Equipes e agentes' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Gestores' })).not.toBeInTheDocument();
  });

  it('gestores tab is shown for the admin', async () => {
    renderPage('tenant_admin');
    expect(await screen.findByRole('link', { name: 'Gestores' })).toHaveAttribute(
      'href',
      '/equipes/gestores',
    );
  });

  it('empty scope shows the invitation to create a team', async () => {
    teamsList.mockResolvedValue({ items: [], activeAgentCount: 0 });
    renderPage();
    expect(
      await screen.findByText('Nenhuma equipe cadastrada. Crie a primeira em "Nova equipe".'),
    ).toBeInTheDocument();
  });

  it('opens Nova equipe when the panel is entered with the create request', async () => {
    const user = renderPage('tenant_admin', '/equipes?cadastrar=1');

    const dialog = await screen.findByRole('dialog', { name: 'Nova equipe' });
    expect(dialog).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(screen.queryByRole('dialog', { name: 'Nova equipe' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Nova equipe' })).toHaveFocus();
    expect(await screen.findByText(metaText('2 equipes · 3 agentes ativos'))).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('does not open a dialog without the create request', async () => {
    renderPage('tenant_admin', '/equipes');
    expect(await screen.findByText(metaText('2 equipes · 3 agentes ativos'))).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('tells that agents work in the Android app, with download and copy link', async () => {
    renderPage();
    const notice = await screen.findByRole('region', {
      name: 'Os agentes trabalham pelo app Alô Cidadão, no celular Android',
    });
    expect(within(notice).getByText(/registra o atendimento com foto/)).toBeVisible();
    expect(within(notice).getByText(/Ainda não há versão para iPhone/)).toBeVisible();
    const download = await within(notice).findByRole('link', { name: 'Baixar o app (Android)' });
    expect(download).toHaveAttribute('href', 'https://homolog.test/app/alocidadao-homolog.apk');
    expect(download).toHaveAttribute('download');
    expect(await within(notice).findByRole('button', { name: 'Copiar link' })).toBeVisible();
  });

  it('without a configured app link, the notice explains the app but has no buttons', async () => {
    vi.mocked(api.publicAgentApp).mockResolvedValue({ androidUrl: null, androidIsApk: false });
    renderPage();
    const notice = await screen.findByRole('region', {
      name: 'Os agentes trabalham pelo app Alô Cidadão, no celular Android',
    });
    await waitFor(() => expect(api.publicAgentApp).toHaveBeenCalled());
    // Deixa a resposta da API chegar à tela antes de conferir a ausência dos botões.
    await act(async () => {
      await Promise.resolve();
    });
    expect(within(notice).queryByRole('link')).toBeNull();
    expect(within(notice).queryByRole('button', { name: 'Copiar link' })).toBeNull();
  });

  async function addNewAgent(user: ReturnType<typeof renderPage>) {
    addAgent.mockResolvedValueOnce(agent({ name: 'Bia Reis' }));
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Bia');
    await user.type(within(dialog).getByLabelText('Celular'), '11977771020');
    await user.type(within(dialog).getByLabelText('E-mail'), 'bia@goiania.go.gov.br');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
  }

  function mockClipboard(writeText: (text: string) => Promise<void>) {
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: vi.fn(writeText) },
    });
    return navigator.clipboard.writeText as ReturnType<typeof vi.fn>;
  }

  it('Copiar link in the added-agent toast copies the app link', async () => {
    const user = renderPage();
    const writeText = mockClipboard(async () => undefined);
    await addNewAgent(user);
    const toastText = await screen.findByText(/^Bia Reis adicionado à equipe\./);
    const toastAction = within(toastText.parentElement!).getByRole('button', {
      name: 'Copiar link',
    });

    await user.click(toastAction);

    expect(writeText).toHaveBeenCalledWith('https://homolog.test/app/alocidadao-homolog.apk');
    expect(
      await screen.findByText(
        'Link do app copiado. Mande para o agente, pelo WhatsApp por exemplo.',
      ),
    ).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('when the browser refuses to copy from the toast, points to the notice', async () => {
    const user = renderPage();
    mockClipboard(async () => {
      throw new Error('denied');
    });
    await addNewAgent(user);
    const toastText = await screen.findByText(/^Bia Reis adicionado à equipe\./);

    await user.click(within(toastText.parentElement!).getByRole('button', { name: 'Copiar link' }));

    expect(
      await screen.findByText(
        'Não foi possível copiar. Use "Copiar link" no aviso do app, nesta página.',
      ),
    ).toBeInTheDocument();
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  it('while the tenant is onboarding, the toast says the invite goes out on activation', async () => {
    const user = renderPage('manager', '/equipes', 'onboarding');
    await addNewAgent(user);
    expect(
      await screen.findByText(
        'Bia Reis adicionado à equipe. O convite por e-mail sai quando a prefeitura for ativada.',
      ),
    ).toBeInTheDocument();
  });
});

const deptLimpeza = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

describe('TeamsPage: mover, desativar e reativar equipe (#23)', () => {
  it('trocar a secretaria pede confirmação com o efeito e salva com departmentId', async () => {
    updateTeam.mockResolvedValue(
      team({ departmentId: deptLimpeza, departmentName: 'Limpeza Urbana' }),
    );
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const edit = await screen.findByRole('dialog', { name: 'Editar equipe' });
    const select = within(edit).getByLabelText('Secretaria');
    // Só as secretarias que o painel devolve (o alcance de quem usa).
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Obras', 'Limpeza Urbana']);
    await user.selectOptions(select, 'Limpeza Urbana');
    await user.click(within(edit).getByRole('button', { name: 'Continuar' }));

    let confirm = await screen.findByRole('dialog', {
      name: 'Mudar a equipe Obras · Centro de secretaria?',
    });
    // Foco no resumo (não no botão de confirmar); "Voltar" devolve ao campo da secretaria.
    await waitFor(() =>
      expect(within(confirm).getByRole('list', { name: 'Efeitos da troca' })).toHaveFocus(),
    );
    await user.click(within(confirm).getByRole('button', { name: 'Voltar' }));
    const again = await screen.findByRole('dialog', { name: 'Editar equipe' });
    await waitFor(() => expect(within(again).getByLabelText('Secretaria')).toHaveFocus());
    await user.click(within(again).getByRole('button', { name: 'Continuar' }));
    confirm = await screen.findByRole('dialog', {
      name: 'Mudar a equipe Obras · Centro de secretaria?',
    });
    expect(confirm).toHaveTextContent('A equipe passa de Obras para Limpeza Urbana.');
    expect(confirm).toHaveTextContent('Os agentes vão junto, sem novo convite.');
    expect(confirm).toHaveTextContent(
      'Gestores só de Obras deixam de ver esta equipe; gestores de Limpeza Urbana passam a ver.',
    );
    expect(updateTeam).not.toHaveBeenCalled();
    await user.click(within(confirm).getByRole('button', { name: 'Mudar secretaria' }));
    expect(updateTeam).toHaveBeenCalledWith(tenantId, teamA, {
      name: 'Obras · Centro',
      baseAddress: 'Rua do Paço, 50',
      baseLocation: { lat: -23.55, lng: -46.63 },
      departmentId: deptLimpeza,
    });
    expect(await screen.findByText('Equipe movida para Limpeza Urbana.')).toBeInTheDocument();
  });

  it('troca recusada por atividade em andamento mostra a contagem e a lista com link', async () => {
    updateTeam.mockRejectedValue(
      new ApiError(409, {
        code: 'team_has_active_work_orders',
        count: 3,
        items: [
          {
            occurrenceId: '99999999-9999-4999-8999-999999999991',
            protocol: '2026-000123',
            title: 'Buraco na via · Rua A, 10',
          },
          {
            occurrenceId: '99999999-9999-4999-8999-999999999992',
            protocol: '2026-000124',
            title: 'Buraco na via · Rua B, 20',
          },
        ],
      }),
    );
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const edit = await screen.findByRole('dialog', { name: 'Editar equipe' });
    await user.selectOptions(within(edit).getByLabelText('Secretaria'), 'Limpeza Urbana');
    await user.click(within(edit).getByRole('button', { name: 'Continuar' }));
    await user.click(await screen.findByRole('button', { name: 'Mudar secretaria' }));

    // Volta ao formulário, com a recusa anunciada.
    const back = await screen.findByRole('dialog', { name: 'Editar equipe' });
    // Só o resumo é anunciado; o foco vai para a recusa inteira (e não para "Cancelar").
    const summary = await within(back).findByRole('alert');
    expect(summary).toHaveTextContent(
      'Esta equipe tem 3 atividades em andamento. Conclua ou reatribua essas atividades antes de mover a equipe.',
    );
    const alert = summary.parentElement!;
    await waitFor(() => expect(alert).toHaveFocus());
    expect(within(alert).getByRole('link', { name: '2026-000123' })).toHaveAttribute(
      'href',
      '/mapa?ocorrencia=99999999-9999-4999-8999-999999999991',
    );
    expect(alert).toHaveTextContent('Buraco na via · Rua B, 20');
    expect(alert).toHaveTextContent('E mais 1 atividade.');
  });

  it('nome ocupado por equipe desativada sugere reativá-la', async () => {
    updateTeam.mockRejectedValue(
      new ApiError(409, { code: 'team_name_taken', inactiveTeamId: teamB }),
    );
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar equipe' });
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(dialog).findByText(
        'Já existe uma equipe desativada com este nome. Reative-a em vez de criar outra, ou use outro nome.',
      ),
    ).toBeInTheDocument();
  });

  it('desativar confirma o efeito; com atividade, a recusa aparece no diálogo', async () => {
    deactivateTeam
      .mockRejectedValueOnce(
        new ApiError(409, {
          code: 'team_has_active_work_orders',
          count: 1,
          items: [
            {
              occurrenceId: '99999999-9999-4999-8999-999999999991',
              protocol: '2026-000123',
              title: 'Buraco na via · Rua A, 10',
            },
          ],
        }),
      )
      .mockResolvedValueOnce(team({ active: false, deactivatedAt: '2026-12-24T12:00:00.000Z' }));
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    const deactivated = team({ active: false, deactivatedAt: '2026-12-24T12:00:00.000Z' });
    const trigger = await screen.findByRole('button', { name: 'Desativar equipe' });
    await user.click(trigger);
    const dialog = await screen.findByRole('dialog', {
      name: 'Desativar a equipe Obras · Centro?',
    });
    expect(dialog).toHaveTextContent('Ela sai das opções de atribuição');
    await user.click(within(dialog).getByRole('button', { name: 'Desativar equipe' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Esta equipe tem 1 atividade em andamento. Conclua ou reatribua essa atividade antes de desativar a equipe.',
    );
    teamsList.mockResolvedValue({ items: [deactivated, teams[1]!], activeAgentCount: 1 });
    await user.click(within(dialog).getByRole('button', { name: 'Desativar equipe' }));
    expect(
      await screen.findByText(metaText('Equipe Obras · Centro desativada.')),
    ).toBeInTheDocument();
    expect(deactivateTeam).toHaveBeenCalledWith(tenantId, teamA);
    // O foco volta ao mesmo botão, que agora diz "Reativar".
    await waitFor(() => expect(trigger).toHaveAccessibleName('Reativar'));
    expect(trigger).toHaveFocus();
  });

  it('equipe desativada: selo em texto, sem Adicionar agente, filtro desligado por padrão', async () => {
    teamsList.mockResolvedValue({
      items: [
        teams[0]!,
        { ...teams[1]!, active: false, deactivatedAt: '2026-12-20T12:00:00.000Z' },
      ],
      activeAgentCount: 2,
    });
    const user = renderPage();
    expect(await screen.findByText(metaText('1 equipe · 2 agentes ativos'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Obras · Zona Norte/ })).not.toBeInTheDocument();
    const filter = screen.getByRole('switch', { name: 'Mostrar desativadas' });
    expect(filter).not.toBeChecked();
    await user.click(filter);
    const card = await screen.findByRole('button', { name: /Obras · Zona Norte/ });
    expect(within(card).getByText('Desativada')).toBeInTheDocument();
    await user.click(card);
    expect(await screen.findByRole('button', { name: 'Reativar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar agente' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Desativar equipe' })).not.toBeInTheDocument();
  });

  it('reativar na mesma secretaria não pede escolha', async () => {
    teamsList.mockResolvedValue({
      items: [team({ active: false, deactivatedAt: '2026-12-20T12:00:00.000Z' })],
      activeAgentCount: 0,
    });
    reactivateTeam.mockResolvedValue(team({}));
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Reativar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reativar a equipe Obras · Centro?' });
    expect(dialog).toHaveTextContent('Ela volta às opções de atribuição em Obras');
    expect(within(dialog).queryByLabelText('Secretaria')).not.toBeInTheDocument();
    await user.click(await within(dialog).findByRole('button', { name: 'Reativar' }));
    expect(reactivateTeam).toHaveBeenCalledWith(tenantId, teamA, {});
    expect(
      await screen.findByText(metaText('Equipe Obras · Centro reativada.')),
    ).toBeInTheDocument();
  });

  it('reativar com a secretaria desligada pede uma secretaria ligada antes', async () => {
    teamsList.mockResolvedValue({
      items: [team({ active: false, deactivatedAt: '2026-12-20T12:00:00.000Z' })],
      activeAgentCount: 0,
    });
    departments.mockResolvedValue({
      items: [
        {
          id: deptObras,
          name: 'Obras',
          kind: 'regular',
          active: false,
          description: null,
          categoryCount: 0,
          teamCount: 0,
          managerCount: 1,
        },
        {
          id: deptLimpeza,
          name: 'Limpeza Urbana',
          kind: 'regular',
          active: true,
          description: null,
          categoryCount: 1,
          teamCount: 0,
          managerCount: 0,
        },
      ],
    });
    reactivateTeam.mockResolvedValue(
      team({ departmentId: deptLimpeza, departmentName: 'Limpeza Urbana' }),
    );
    const user = renderPage('tenant_admin', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Reativar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reativar a equipe Obras · Centro?' });
    const select = await within(dialog).findByLabelText('Secretaria');
    expect(dialog).toHaveTextContent('A secretaria Obras foi desligada.');
    // Só as ligadas.
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Selecione', 'Limpeza Urbana']);
    const confirm = within(dialog).getByRole('button', { name: 'Reativar' });
    expect(confirm).toBeDisabled();
    await user.selectOptions(select, 'Limpeza Urbana');
    await user.click(confirm);
    expect(reactivateTeam).toHaveBeenCalledWith(tenantId, teamA, { departmentId: deptLimpeza });
    expect(
      await screen.findByText(metaText('Equipe Obras · Centro reativada em Limpeza Urbana.')),
    ).toBeInTheDocument();
  });

  it('histórico lista as mudanças com quem fez e quando', async () => {
    teamEvents.mockResolvedValue({
      items: [
        {
          id: 'f1111111-1111-4111-8111-111111111111',
          kind: 'moved',
          fromDepartmentName: 'Obras',
          toDepartmentName: 'Infraestrutura',
          actorName: 'Ana Souza',
          actorRole: 'tenant_admin',
          createdAt: '2026-12-24T15:00:00.000Z',
        },
        {
          id: 'f2222222-2222-4222-8222-222222222222',
          kind: 'deactivated',
          fromDepartmentName: null,
          toDepartmentName: null,
          actorName: 'Equipe Alô Cidadão',
          actorRole: 'staff',
          createdAt: '2026-12-20T15:00:00.000Z',
        },
      ],
    });
    renderPage();
    const history = await screen.findByRole('region', { name: 'Histórico' });
    const items = within(history)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(items).toEqual([
      'Movida de Obras para Infraestrutura por Ana Souza em 24 dez 2026',
      'Desativada por Equipe Alô Cidadão em 20 dez 2026',
    ]);
  });

  it('desativar a equipe aberta por padrão (sem ?equipe=) mantém a mesma equipe aberta', async () => {
    deactivateTeam.mockResolvedValue(
      team({ active: false, deactivatedAt: '2026-12-24T12:00:00.000Z' }),
    );
    const user = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Desativar equipe' }));
    teamsList.mockResolvedValue({
      items: [team({ active: false, deactivatedAt: '2026-12-24T12:00:00.000Z' }), teams[1]!],
      activeAgentCount: 1,
    });
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Desativar equipe' }),
    );
    expect(
      await screen.findByText(metaText('Equipe Obras · Centro desativada.')),
    ).toBeInTheDocument();
    const reactivate = await screen.findByRole('button', { name: 'Reativar' });
    await waitFor(() => expect(reactivate).toHaveFocus());
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('Obras · Centro');
  });

  it('reativar: se a API avisa que a secretaria foi desligada, pede outra sem oferecer a antiga', async () => {
    teamsList.mockResolvedValue({
      items: [team({ active: false, deactivatedAt: '2026-12-20T12:00:00.000Z' })],
      activeAgentCount: 0,
    });
    reactivateTeam
      .mockRejectedValueOnce(
        new ApiError(422, { code: 'department_not_eligible', departmentInactive: true }),
      )
      .mockResolvedValueOnce(team({ departmentId: deptLimpeza, departmentName: 'Limpeza Urbana' }));
    const user = renderPage('tenant_admin', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Reativar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reativar a equipe Obras · Centro?' });
    await user.click(await within(dialog).findByRole('button', { name: 'Reativar' }));
    const select = await within(dialog).findByLabelText('Secretaria');
    expect(dialog).toHaveTextContent('A secretaria Obras foi desligada.');
    expect(within(dialog).queryByRole('alert')).not.toBeInTheDocument();
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Selecione', 'Limpeza Urbana']);
    await user.selectOptions(select, 'Limpeza Urbana');
    await user.click(within(dialog).getByRole('button', { name: 'Reativar' }));
    expect(reactivateTeam).toHaveBeenLastCalledWith(tenantId, teamA, { departmentId: deptLimpeza });
  });
  it('sem outra equipe ativa a acrescentar, o menu não oferece "Adicionar a outra equipe"', async () => {
    teamsList.mockResolvedValue({
      items: [
        teams[0]!,
        { ...teams[1]!, active: false, deactivatedAt: '2026-12-20T12:00:00.000Z' },
      ],
      activeAgentCount: 2,
    });
    const user = renderPage();
    await screen.findByText('João Pereira');
    await user.click(screen.getByRole('button', { name: 'Ações de João Pereira' }));
    expect(screen.getByRole('menuitem', { name: 'Trocar e-mail' })).toBeInTheDocument();
    expect(
      screen.queryByRole('menuitem', { name: 'Adicionar a outra equipe' }),
    ).not.toBeInTheDocument();
  });

  it('todas desativadas: explica por que a lista está vazia e como ver as desativadas', async () => {
    teamsList.mockResolvedValue({
      items: teams.map((item) => ({
        ...item,
        active: false,
        deactivatedAt: '2026-12-20T12:00:00.000Z',
      })),
      activeAgentCount: 0,
    });
    renderPage();
    expect(
      await screen.findByText(
        'Nenhuma equipe ativa. Ligue "Mostrar desativadas" para ver as 2 equipes desativadas.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Equipes' })).not.toBeInTheDocument();
  });

  it('enquanto a lista carrega, não diz que não há equipe ativa', async () => {
    teamsList.mockReturnValue(new Promise(() => {}));
    renderPage();
    await screen.findByRole('heading', { name: 'Equipes e agentes' });
    expect(screen.queryByText(/^Nenhuma equipe ativa/)).not.toBeInTheDocument();
  });

  it('desativar uma equipe que já saiu do alcance avisa, atualiza a lista e leva o foco ao aviso', async () => {
    deactivateTeam.mockRejectedValueOnce(new ApiError(404, { code: 'team_not_found' }));
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Desativar equipe' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Desativar a equipe Obras · Centro?',
    });
    const calls = teamsList.mock.calls.length;
    await user.click(within(dialog).getByRole('button', { name: 'Desativar equipe' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert).toHaveTextContent('Esta equipe não está mais disponível para você.');
    expect(alert).toHaveFocus();
    await waitFor(() => expect(teamsList.mock.calls.length).toBeGreaterThan(calls));
  });

  it('com atividade em andamento, a secretaria fica só leitura em Editar, com a lista recolhida', async () => {
    activeWork.mockResolvedValue({
      count: 2,
      items: [
        {
          occurrenceId: '99999999-9999-4999-8999-999999999991',
          protocol: '2026-000123',
          title: 'Buraco na via · Rua A, 10',
        },
      ],
    });
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Editar' }));
    const edit = await screen.findByRole('dialog', { name: 'Editar equipe' });
    expect(
      await within(edit).findByText(
        'Para mudar a secretaria, conclua ou reatribua antes as 2 atividades em andamento desta equipe.',
      ),
    ).toBeInTheDocument();
    expect(within(edit).queryByLabelText('Secretaria')).toBeNull();
    expect(within(edit).getByText('Obras')).toBeInTheDocument();
    await user.click(within(edit).getByText('Ver as atividades'));
    expect(within(edit).getByRole('link', { name: '2026-000123' })).toBeVisible();
    expect(within(edit).getByText('E mais 1 atividade.')).toBeInTheDocument();
    // Renomear segue valendo: o botão é Salvar, não Continuar.
    expect(within(edit).getByRole('button', { name: 'Salvar' })).toBeInTheDocument();
  });

  it('com atividade em andamento, desativar abre já como recusa, com a lista e sem o botão de confirmar', async () => {
    activeWork.mockResolvedValue({
      count: 4,
      items: [
        {
          occurrenceId: '99999999-9999-4999-8999-999999999991',
          protocol: '2026-000123',
          title: 'Buraco na via · Rua A, 10',
        },
      ],
    });
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Desativar equipe' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Não dá para desativar a equipe Obras · Centro',
    });
    expect(activeWork).toHaveBeenCalledWith(tenantId, teamA);
    expect(within(dialog).getByRole('alert')).toHaveTextContent(
      'Esta equipe tem 4 atividades em andamento. Conclua ou reatribua essas atividades antes de desativar a equipe.',
    );
    expect(within(dialog).getByRole('link', { name: '2026-000123' })).toBeInTheDocument();
    expect(within(dialog).getByText('E mais 3 atividades.')).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Desativar equipe' })).toBeNull();
    await user.click(within(dialog).getByRole('button', { name: 'Entendi' }));
    expect(deactivateTeam).not.toHaveBeenCalled();
  });

  it('desativar recusado por atividade leva o foco à recusa', async () => {
    deactivateTeam.mockRejectedValueOnce(
      new ApiError(409, { code: 'team_has_active_work_orders', count: 2, items: [] }),
    );
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Desativar equipe' }));
    const dialog = await screen.findByRole('dialog', {
      name: 'Desativar a equipe Obras · Centro?',
    });
    await user.click(within(dialog).getByRole('button', { name: 'Desativar equipe' }));
    const alert = await within(dialog).findByRole('alert');
    expect(alert.parentElement).toHaveFocus();
  });

  it('reativar uma equipe que outra pessoa já reativou avisa e atualiza a lista', async () => {
    teamsList.mockResolvedValue({
      items: [team({ active: false, deactivatedAt: '2026-12-20T12:00:00.000Z' })],
      activeAgentCount: 0,
    });
    reactivateTeam.mockRejectedValueOnce(new ApiError(409, { code: 'team_already_active' }));
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Reativar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Reativar a equipe Obras · Centro?' });
    await user.click(await within(dialog).findByRole('button', { name: 'Reativar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Esta equipe já foi reativada por outra pessoa.',
    );
  });

  it('adicionar agente numa equipe desativada no meio do caminho explica e atualiza', async () => {
    addAgent.mockRejectedValueOnce(new ApiError(422, { code: 'team_not_eligible' }));
    const user = renderPage('manager', `/equipes?equipe=${teamA}`);
    await user.click(await screen.findByRole('button', { name: 'Adicionar agente' }));
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar agente' });
    await user.type(within(dialog).getByLabelText('Nome'), 'Ana Souza');
    await user.type(within(dialog).getByLabelText('Celular'), '11988887777');
    await user.type(within(dialog).getByLabelText('E-mail'), 'ana@example.com');
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Esta equipe foi desativada e não recebe agentes.',
    );
  });
});
