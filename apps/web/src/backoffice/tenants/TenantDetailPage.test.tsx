import { ApiError } from '@alocidadao/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Link, MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
import { ToastProvider } from '../../ui/Toast';
import { TenantDetailPage } from './TenantDetailPage';
import { metaText } from '../../test/meta-text';

vi.mock('../../api', () => ({
  api: {
    backofficeTenant: vi.fn(),
    backofficeContext: vi.fn(),
    backofficeSetTenantStatus: vi.fn(),
    backofficeEnterSupport: vi.fn(),
    backofficeUpdateContract: vi.fn(),
    backofficeNeighborhoods: vi.fn(),
    backofficePutNeighborhoods: vi.fn(),
    backofficeResetNeighborhoods: vi.fn(),
  },
}));

const tenant = vi.mocked(api.backofficeTenant);
const context = vi.mocked(api.backofficeContext);
const setStatus = vi.mocked(api.backofficeSetTenantStatus);
const enterSupport = vi.mocked(api.backofficeEnterSupport);
const neighborhoods = vi.mocked(api.backofficeNeighborhoods);

const id = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const otherId = '9a1b2c3d-4e5f-4a6b-8c7d-0e1f2a3b4c5d';

function detail(over: Record<string, unknown> = {}, stats: Record<string, unknown> = {}) {
  return {
    id,
    displayName: 'Prefeitura de São Paulo',
    state: 'SP',
    ibgeCode: '3550308',
    status: 'active',
    centralPhone: '156',
    contract: {
      plan: 'complete',
      includedPanelUsers: 50,
      startsOn: '2026-11-01',
      endsOn: '2027-10-31',
    },
    stats: {
      citizenCount: 8912,
      openCount: 148,
      staleTriageCount: 32,
      awaitingReviewCount: 5,
      lateReviewCount: 2,
      lateCount: 15,
      oldestDueAt: '2026-09-04T12:00:00-03:00',
      staleImpedimentCount: 0,
      avgResolutionDays: 3.9,
      teamCount: 5,
      activeAgentCount: 14,
      invitedAgentCount: 1,
      managerCount: 4,
      adminCount: 1,
      activeCategoryCount: 9,
      panelUserCount: 18,
      ...stats,
    },
    recentStaffActions: [
      { action: 'support.enter', staffName: 'Lucas Prado', at: '2026-10-26T13:02:00Z' },
      { action: 'inventada.acao', staffName: 'Marina Dias', at: '2026-10-25T19:30:00Z' },
      { action: 'tenant.create', staffName: 'Marina Dias', at: '2026-10-12T15:00:00Z' },
    ],
    ...over,
  } as never;
}

function LocationProbe() {
  const location = useLocation();
  return <p data-testid="location">{location.search}</p>;
}

function renderPage(search = '') {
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
          <MemoryRouter initialEntries={[`/backoffice/prefeituras/${id}${search}`]}>
            <Routes>
              <Route
                path="/backoffice/prefeituras/:id"
                element={
                  <>
                    <TenantDetailPage />
                    <LocationProbe />
                    <Link to={`/backoffice/prefeituras/${otherId}?aba=contrato`}>ir para B</Link>
                    <Link to={`/backoffice/prefeituras/${id}?aba=contrato`}>ir para A</Link>
                  </>
                }
              />
              <Route path="/mapa" element={<p>tela mapa</p>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-10-26T15:00:00Z') });
  context.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole: 'admin' } as never);
  tenant.mockResolvedValue(detail());
});
afterEach(() => vi.useRealTimers());

describe('TenantDetailPage', () => {
  it('detail shows stats, people, contract and recent actions with labels', async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'Prefeitura de São Paulo' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ativa')).toBeInTheDocument();
    expect(
      screen.getByText(
        metaText('SP · IBGE 3550308 · central 156 · cliente desde 1 nov 2026 · plano Completo'),
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Visão geral')).toBeInTheDocument();

    expect(screen.getByText('8.912')).toBeInTheDocument();
    expect(screen.getByText('fizeram ao menos 1 relato')).toBeInTheDocument();
    expect(screen.getByText('148')).toBeInTheDocument();
    // O atraso é o do prazo da etapa, no texto das filas do painel (A322).
    expect(screen.getAllByText(/^15 atrasadas, a mais atrasada há\s/)[0]).toBeInTheDocument();
    expect(screen.getByText('serviços para o gestor conferir')).toBeInTheDocument();
    expect(screen.getByText('3,9 dias')).toBeInTheDocument();
    expect(screen.getByText('últimos 30 dias')).toBeInTheDocument();

    expect(screen.getByText('14 ativos · 1 convidado')).toBeInTheDocument();
    // Só as equipes ativas contam (#23).
    expect(screen.getByText('5 ativas')).toBeInTheDocument();
    expect(screen.getByText('4 · 1 admin')).toBeInTheDocument();
    expect(screen.getByText('9 ativas')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /^Gerenciar/ })).toHaveLength(4);

    expect(screen.getByText('1 nov 2026 a 31 out 2027')).toBeInTheDocument();
    expect(screen.getByText('18 em uso, de 50 no plano')).toBeInTheDocument();

    expect(screen.getByText('Entrou no painel (suporte)')).toBeInTheDocument();
    expect(screen.getByText('Lucas Prado · hoje, 10:02')).toBeInTheDocument();
    expect(screen.getByText('Fez uma alteração')).toBeInTheDocument();
    expect(screen.getByText('Marina Dias · ontem, 16:30')).toBeInTheDocument();
    expect(screen.getByText('Criou a prefeitura')).toBeInTheDocument();
    expect(screen.getByText('Marina Dias · 12 out')).toBeInTheDocument();
  });

  it('uses singulars, zero variants, no contract and no central', async () => {
    tenant.mockResolvedValue(
      detail(
        { contract: null, centralPhone: null, recentStaffActions: [] },
        {
          staleTriageCount: 0,
          awaitingReviewCount: 0,
          lateReviewCount: 0,
          lateCount: 0,
          oldestDueAt: null,
          avgResolutionDays: null,
          activeAgentCount: 1,
          invitedAgentCount: 0,
          adminCount: 2,
          activeCategoryCount: 1,
        },
      ),
    );
    renderPage();
    expect(await screen.findByText(metaText('SP · IBGE 3550308'))).toBeInTheDocument();
    expect(screen.getByText('nenhuma atrasada')).toBeInTheDocument();
    expect(screen.getByText('1 ativo')).toBeInTheDocument();
    expect(screen.getByText('4 · 2 admins')).toBeInTheDocument();
    expect(screen.getByText('1 ativa')).toBeInTheDocument();
    expect(screen.getByText('Nenhuma ação da equipe Alô Cidadão ainda.')).toBeInTheDocument();
  });

  it('joins the same action in a row and still shows the older ones', async () => {
    const repeated = Array.from({ length: 6 }, (_, index) => ({
      action: 'support.enter',
      staffName: 'Lucas Prado',
      at: `2026-10-26T13:0${5 - index}:00Z`,
    }));
    tenant.mockResolvedValue(
      detail({
        recentStaffActions: [
          ...repeated,
          { action: 'tenant.create', staffName: 'Marina Dias', at: '2026-10-12T15:00:00Z' },
        ],
      }),
    );
    renderPage();
    expect(await screen.findByText(/· 6 vezes$/)).toBeInTheDocument();
    expect(screen.getByText(/\(a última\)$/)).toBeInTheDocument();
    expect(screen.getByText('Marina Dias · 12 out')).toBeInTheDocument();
  });

  it('open card turns warning only with late occurrences (A322)', async () => {
    renderPage();
    const card = (await screen.findByText('Na triagem e em atendimento')).parentElement!;
    expect(card).toHaveAttribute('data-tone', 'warning');
    expect(within(card).getByText(/^15 atrasadas/)).toBeInTheDocument();
    expect(screen.getByText('Aguardando revisão').parentElement).not.toHaveAttribute('data-tone');
    expect(screen.getByText('Cidadãos', { selector: 'span' }).parentElement).not.toHaveAttribute(
      'data-tone',
    );
  });

  it('open card is plain without late occurrences', async () => {
    tenant.mockResolvedValue(detail({}, { lateCount: 0, oldestDueAt: null }));
    renderPage();
    const card = (await screen.findByText('Na triagem e em atendimento')).parentElement!;
    expect(card).not.toHaveAttribute('data-tone');
  });

  it('activate asks for confirmation and shows tenant_not_ready', async () => {
    tenant.mockResolvedValue(detail({ status: 'onboarding' }));
    setStatus.mockRejectedValueOnce(new ApiError(422, { code: 'tenant_not_ready' }));
    vi.useRealTimers();
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Ativar prefeitura' }));
    const dialog = screen.getByRole('dialog', { name: 'Ativar Prefeitura de São Paulo?' });
    expect(
      within(dialog).getByText(
        'Ela passa a aparecer para os cidadãos do município, que poderão registrar relatos.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Ativar' }));
    expect(setStatus).toHaveBeenCalledWith(id, { action: 'activate' });
    expect(
      await screen.findByText(
        'Antes de ativar, libere ao menos uma atividade e cadastre uma equipe.',
      ),
    ).toBeInTheDocument();

    setStatus.mockResolvedValueOnce({ status: 'active' });
    if (!screen.queryByRole('dialog')) {
      await user.click(screen.getByRole('button', { name: 'Ativar prefeitura' }));
    }
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: 'Ativar' }));
    expect(await screen.findByText('Prefeitura ativada.')).toBeInTheDocument();
  });

  it('suspend lives in the Contrato tab, away from the header (A278)', async () => {
    renderPage();
    expect(
      await screen.findByRole('button', { name: 'Entrar no painel da prefeitura' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Suspender' })).not.toBeInTheDocument();
  });

  it('suspend asks for confirmation; reactivate does not', async () => {
    vi.useRealTimers();
    setStatus.mockResolvedValue({ status: 'suspended' });
    renderPage('?aba=contrato');
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Suspender' }));
    const dialog = screen.getByRole('dialog', { name: 'Suspender Prefeitura de São Paulo?' });
    expect(
      within(dialog).getByText(
        'Os cidadãos deixam de conseguir registrar relatos no município, e gestores e agentes perdem o acesso. Os relatos abertos ficam como estão.',
      ),
    ).toBeInTheDocument();
    expect(setStatus).not.toHaveBeenCalled();
    tenant.mockResolvedValue(detail({ status: 'suspended' }));
    await user.click(within(dialog).getByRole('button', { name: 'Suspender' }));
    expect(setStatus).toHaveBeenCalledWith(id, { action: 'suspend' });
    expect(await screen.findByText('Prefeitura suspensa.')).toBeInTheDocument();

    // suspensa: entrar desabilitado com ajuda; reativar sem diálogo
    const enter = await screen.findByRole('button', { name: 'Entrar no painel da prefeitura' });
    expect(enter).toBeDisabled();
    expect(screen.getByText('Reative a prefeitura para entrar no painel.')).toBeInTheDocument();
    setStatus.mockResolvedValue({ status: 'active' });
    await user.click(screen.getByRole('button', { name: 'Reativar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(setStatus).toHaveBeenLastCalledWith(id, { action: 'reactivate' });
    expect(await screen.findByText('Prefeitura reativada.')).toBeInTheDocument();
  });

  it('support role sees no status actions', async () => {
    context.mockResolvedValue({
      user: { id: 'u', name: 'Sara' },
      platformRole: 'support',
    } as never);
    renderPage();
    expect(
      await screen.findByRole('button', { name: 'Entrar no painel da prefeitura' }),
    ).toBeEnabled();
    expect(screen.queryByRole('button', { name: 'Suspender' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ativar prefeitura' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Reativar' })).not.toBeInTheDocument();
  });

  it('enter support stores the tenant and opens the map', async () => {
    vi.useRealTimers();
    enterSupport.mockResolvedValue(undefined);
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('button', { name: 'Entrar no painel da prefeitura' }));
    expect(await screen.findByText('tela mapa')).toBeInTheDocument();
    expect(enterSupport).toHaveBeenCalledWith(id);
    expect(JSON.parse(sessionStorage.getItem('ac_support_tenant')!)).toEqual({
      tenantId: id,
      displayName: 'Prefeitura de São Paulo',
    });
  });

  it('tabs follow ?aba', async () => {
    vi.useRealTimers();
    neighborhoods.mockResolvedValue({ count: 0, source: null });
    renderPage();
    const user = userEvent.setup();
    const nav = await screen.findByRole('navigation', { name: 'Seções' });
    expect(
      within(nav)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Visão geral', 'Dados e contrato', 'Pessoas', 'Configuração', 'Auditoria']);
    expect(within(nav).getByRole('link', { name: 'Visão geral' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(screen.getByText('Pessoas da prefeitura')).toBeInTheDocument();

    await user.click(within(nav).getByRole('link', { name: 'Dados e contrato' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?aba=contrato');
    expect(await screen.findByRole('button', { name: 'Salvar contrato' })).toBeInTheDocument();
    expect(screen.queryByText('Pessoas da prefeitura')).not.toBeInTheDocument();
    expect(within(nav).getByRole('link', { name: 'Dados e contrato' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    // Grupo com várias abas: abre a primeira e mostra as outras numa segunda linha.
    await user.click(within(nav).getByRole('link', { name: 'Configuração' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?aba=postos');
    const inner = screen.getByRole('navigation', { name: 'Configuração' });
    expect(
      within(inner)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Secretarias', 'Atividades', 'Workflows', 'Parâmetros']);
    expect(within(inner).getByRole('link', { name: 'Secretarias' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    await user.click(within(nav).getByRole('link', { name: 'Visão geral' }));
    expect(screen.getByText('Pessoas da prefeitura')).toBeInTheDocument();
    expect(screen.getByTestId('location')).toHaveTextContent('');
  });

  it('unknown ?aba falls back to the overview', async () => {
    renderPage('?aba=inventada');
    expect(await screen.findByText('Pessoas da prefeitura')).toBeInTheDocument();
  });

  it('Gerenciar opens the matching tab', async () => {
    vi.useRealTimers();
    renderPage();
    const user = userEvent.setup();
    await user.click(await screen.findByRole('link', { name: 'Gerenciar equipes' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?aba=equipes');
    expect(
      within(screen.getByRole('navigation', { name: 'Seções' })).getByRole('link', {
        name: 'Pessoas',
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(
      within(screen.getByRole('navigation', { name: 'Pessoas' })).getByRole('link', {
        name: 'Equipes e agentes',
      }),
    ).toHaveAttribute('aria-current', 'page');
    expect(enterSupport).not.toHaveBeenCalled();

    await user.click(screen.getByRole('link', { name: 'Visão geral' }));
    await user.click(screen.getByRole('link', { name: 'Gerenciar agentes' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?aba=equipes');
    await user.click(screen.getByRole('link', { name: 'Visão geral' }));
    await user.click(screen.getByRole('link', { name: 'Gerenciar gestores' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?aba=gestores');
    await user.click(screen.getByRole('link', { name: 'Visão geral' }));
    await user.click(screen.getByRole('link', { name: 'Gerenciar atividades' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?aba=atividades');
  });

  it('support sees the contract read-only and no Auditoria tab', async () => {
    context.mockResolvedValue({
      user: { id: 'u', name: 'Sara' },
      platformRole: 'support',
    } as never);
    neighborhoods.mockResolvedValue({ count: 12, source: 'tenant' });
    renderPage('?aba=contrato');
    expect(await screen.findByLabelText('Nome de exibição')).toBeDisabled();
    expect(screen.getByLabelText('Plano')).toBeDisabled();
    expect(screen.getByLabelText('Início da vigência')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar contrato' })).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Carregar arquivo de bairros' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Voltar para a malha do IBGE' }),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Auditoria' })).not.toBeInTheDocument();
  });

  it('admin sees the Auditoria tab', async () => {
    renderPage();
    expect(await screen.findByRole('link', { name: 'Auditoria' })).toBeInTheDocument();
  });

  it('support opening ?aba=auditoria lands on the overview', async () => {
    context.mockResolvedValue({
      user: { id: 'u', name: 'Sara' },
      platformRole: 'support',
    } as never);
    renderPage('?aba=auditoria');
    expect(await screen.findByText('Pessoas da prefeitura')).toBeInTheDocument();
  });

  it('contract tab resets when navigating to another tenant', async () => {
    neighborhoods.mockResolvedValue({ count: 12, source: 'tenant' });
    tenant.mockImplementation(async (tenantId: string) =>
      tenantId === id
        ? detail()
        : detail({ id: otherId, displayName: 'Prefeitura de Campinas', ibgeCode: '3509502' }),
    );
    const user = userEvent.setup();
    renderPage('?aba=contrato');
    expect(await screen.findByDisplayValue('Prefeitura de São Paulo')).toBeInTheDocument();
    // Deixa as duas prefeituras no cache para a troca ser imediata.
    await user.click(screen.getByRole('link', { name: 'ir para B' }));
    expect(await screen.findByDisplayValue('Prefeitura de Campinas')).toBeInTheDocument();
    await user.click(screen.getByRole('link', { name: 'ir para A' }));
    const field = await screen.findByDisplayValue('Prefeitura de São Paulo');
    await user.clear(field);
    await user.type(field, 'Nome editado');

    await user.click(screen.getByRole('link', { name: 'ir para B' }));
    expect(await screen.findByDisplayValue('Prefeitura de Campinas')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('Nome editado')).not.toBeInTheDocument();
  });
});
