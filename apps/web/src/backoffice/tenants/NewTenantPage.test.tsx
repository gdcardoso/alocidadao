import { ApiError } from '@alocidadao/api-client';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
import { ToastProvider } from '../../ui/Toast';
import { NewTenantPage } from './NewTenantPage';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeMunicipalities: vi.fn(),
    backofficeCreateTenant: vi.fn(),
    backofficeDepartmentCatalog: vi.fn(),
    backofficeFrozenAccountCode: vi.fn(),
    backofficeRecoverFrozenAccount: vi.fn(),
    backofficeReleaseFrozenCpf: vi.fn(),
  },
}));

const context = vi.mocked(api.backofficeContext);
const search = vi.mocked(api.backofficeMunicipalities);
const create = vi.mocked(api.backofficeCreateTenant);
const listCatalog = vi.mocked(api.backofficeDepartmentCatalog);

const entry = (id: string, name: string, active = true, systemKey: string | null = null) => ({
  id,
  name,
  description: null,
  active,
  origin: 'base' as const,
  systemKey,
  tenantCount: 0,
});
const OBRAS = '00000000-0000-4000-8000-0000000000a1';
const MEIO = '00000000-0000-4000-8000-0000000000a2';
const SERVICOS = '00000000-0000-4000-8000-0000000000a3';
const SAUDE = '00000000-0000-4000-8000-0000000000a4';
const CULTURA = '00000000-0000-4000-8000-0000000000a5';
const sendCode = vi.mocked(api.backofficeFrozenAccountCode);
const recover = vi.mocked(api.backofficeRecoverFrozenAccount);

function renderPage(role: 'admin' | 'support' = 'admin') {
  context.mockResolvedValue({ platformRole: role } as never);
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
          <MemoryRouter initialEntries={['/backoffice/prefeituras/nova']}>
            <Routes>
              <Route path="/backoffice/prefeituras" element={<p>tela lista</p>} />
              <Route path="/backoffice/prefeituras/nova" element={<NewTenantPage />} />
              <Route path="/backoffice/prefeituras/:id" element={<p>tela detalhe</p>} />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

async function pickMunicipality(user: ReturnType<typeof userEvent.setup>) {
  await user.type(await screen.findByRole('combobox', { name: 'Buscar município (IBGE)' }), 'soro');
  await user.click(await screen.findByRole('option', { name: /Sorocaba — SP · 3552205/ }));
}

async function fillRest(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Nome'), 'Maria Souza');
  await user.type(screen.getByLabelText('CPF'), '52998224725');
  await user.type(screen.getByLabelText('E-mail institucional'), 'Maria@Sorocaba.sp.gov.br');
  await user.type(screen.getByLabelText('Início da vigência'), '2026-11-01');
}

beforeEach(() => {
  vi.clearAllMocks();
  listCatalog.mockResolvedValue({
    items: [
      entry(OBRAS, 'Obras', true, 'obras'),
      entry(MEIO, 'Meio Ambiente', true, 'meio_ambiente'),
      entry(SERVICOS, 'Serviços Públicos', true, 'servicos_publicos'),
      entry(SAUDE, 'Saúde'),
      entry(CULTURA, 'Cultura'),
      entry('00000000-0000-4000-8000-0000000000a6', 'Turismo', false),
    ],
  });
  search.mockResolvedValue({
    items: [
      { ibgeCode: '3552205', name: 'Sorocaba', state: 'SP', taken: false },
      { ibgeCode: '3552403', name: 'Sorocabana', state: 'SP', taken: true },
    ],
  });
});

describe('NewTenantPage', () => {
  it('as secretarias das categorias padrão ficam marcadas e travadas enquanto a opção está ligada', async () => {
    const user = userEvent.setup();
    renderPage();
    const group = await screen.findByRole('group', { name: 'Secretarias do catálogo' });
    for (const name of ['Obras', 'Meio Ambiente', 'Serviços Públicos']) {
      const box = within(group).getByRole('checkbox', { name });
      expect(box).toBeChecked();
      expect(box).toHaveAttribute('aria-disabled', 'true');
      expect(box).toHaveAccessibleDescription('Usada pelas categorias padrão');
    }
    expect(within(group).getByRole('checkbox', { name: 'Saúde' })).not.toBeChecked();
    expect(within(group).queryByRole('checkbox', { name: 'Turismo' })).not.toBeInTheDocument();
    expect(within(group).getByText('3 secretarias marcadas')).toBeVisible();
    expect(screen.getByText(/A central \(Prefeitura\) já vem com toda prefeitura/)).toBeVisible();

    await user.click(screen.getByRole('checkbox', { name: /Copiar o catálogo padrão/ }));
    const obras = within(group).getByRole('checkbox', { name: 'Obras' });
    expect(obras).not.toBeChecked();
    expect(obras).not.toHaveAttribute('aria-disabled');
    expect(within(group).getByText('Nenhuma secretaria marcada')).toBeVisible();
  });

  it('trava a secretaria padrão pela referência fixa, mesmo renomeada no catálogo', async () => {
    listCatalog.mockResolvedValue({
      items: [
        entry(OBRAS, 'Obras', true, 'obras'),
        entry(MEIO, 'Meio Ambiente', true, 'meio_ambiente'),
        entry(SERVICOS, 'Zeladoria Urbana', true, 'servicos_publicos'),
        entry(SAUDE, 'Serviços Públicos'),
      ],
    });
    renderPage();
    const group = await screen.findByRole('group', { name: 'Secretarias do catálogo' });
    const renamed = within(group).getByRole('checkbox', { name: 'Zeladoria Urbana' });
    expect(renamed).toBeChecked();
    expect(renamed).toHaveAttribute('aria-disabled', 'true');
    // Uma entrada qualquer com o nome antigo não é a padrão.
    expect(within(group).getByRole('checkbox', { name: 'Serviços Públicos' })).not.toBeChecked();
  });

  it('envia as secretarias escolhidas, sem repetir as das categorias padrão', async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' });
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    const group = await screen.findByRole('group', { name: 'Secretarias do catálogo' });
    await user.click(within(group).getByRole('checkbox', { name: 'Saúde' }));
    await user.click(within(group).getByRole('checkbox', { name: 'Cultura' }));
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ copyDefaultCatalog: true, departmentCatalogIds: [SAUDE, CULTURA] }),
    );
  });

  it('sem categorias padrão, uma secretaria antes travada só vai se marcada', async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' });
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    const group = await screen.findByRole('group', { name: 'Secretarias do catálogo' });
    await user.click(screen.getByRole('checkbox', { name: /Copiar o catálogo padrão/ }));
    await user.click(within(group).getByRole('checkbox', { name: 'Obras' }));
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ copyDefaultCatalog: false, departmentCatalogIds: [OBRAS] }),
    );
  });

  it('recusa por secretaria padrão fora do catálogo diz qual', async () => {
    const user = userEvent.setup();
    create.mockRejectedValue(
      new ApiError(409, { code: 'default_department_missing', department: 'Obras' }),
    );
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    await screen.findByRole('group', { name: 'Secretarias do catálogo' });
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'A secretaria Obras das categorias padrão não está ativa no catálogo.',
    );
  });

  it('choosing a municipality fills the display name and shows the IBGE notice', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickMunicipality(user);
    expect(screen.getByLabelText('Nome de exibição')).toHaveValue('Prefeitura de Sorocaba');
    expect(screen.getByLabelText('Central de atendimento')).toHaveValue('156');
    expect(screen.getByText('Limite do município importado do IBGE')).toBeInTheDocument();
    expect(
      screen.getByText('Usado para saber em qual prefeitura cai cada solicitação.'),
    ).toBeInTheDocument();
  });

  it('taken municipalities are disabled', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.type(
      await screen.findByRole('combobox', { name: 'Buscar município (IBGE)' }),
      'soro',
    );
    const taken = await screen.findByRole('option', { name: /Sorocabana/ });
    expect(taken).toHaveAttribute('aria-disabled', 'true');
    expect(taken).toHaveTextContent('já cadastrado');
    await user.click(taken);
    expect(screen.queryByText('Limite do município importado do IBGE')).not.toBeInTheDocument();
  });

  it('create sends the body and opens the new tenant with the notice', async () => {
    const user = userEvent.setup();
    create.mockResolvedValue({ id: '11111111-1111-4111-8111-111111111111' });
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(await screen.findByText('tela detalhe')).toBeInTheDocument();
    expect(screen.getByText('Prefeitura criada. Ela está em implantação.')).toBeInTheDocument();
    expect(create).toHaveBeenCalledWith({
      ibgeCode: '3552205',
      displayName: 'Prefeitura de Sorocaba',
      centralPhone: '156',
      admin: { name: 'Maria Souza', cpf: '52998224725', email: 'maria@sorocaba.sp.gov.br' },
      contract: { plan: 'essential', includedPanelUsers: 50, startsOn: '2026-11-01', endsOn: null },
      copyDefaultCatalog: true,
      departmentCatalogIds: [],
    });
  });

  it('server errors land on the right fields', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    const submit = screen.getByRole('button', { name: 'Criar prefeitura' });

    create.mockRejectedValueOnce(
      new ApiError(409, { code: 'email_mismatch', maskedEmail: 'm***@x.gov.br' }),
    );
    await user.click(submit);
    expect(
      await screen.findByText('Este CPF já tem outro e-mail cadastrado: m***@x.gov.br.'),
    ).toBeInTheDocument();

    create.mockRejectedValueOnce(new ApiError(409, { code: 'email_in_use' }));
    await user.click(submit);
    expect(
      await screen.findByText('Este e-mail já está cadastrado no sistema, em outra conta.'),
    ).toBeInTheDocument();

    create.mockRejectedValueOnce(new ApiError(409, { code: 'staff_account_not_allowed' }));
    await user.click(submit);
    expect(
      await screen.findByText('Esta pessoa é da equipe Alô Cidadão. Use outro CPF.'),
    ).toBeInTheDocument();
    expect(screen.getByLabelText('CPF')).toHaveAttribute('aria-invalid', 'true');

    create.mockRejectedValueOnce(new ApiError(409, { code: 'tenant_exists' }));
    await user.click(submit);
    expect(
      await screen.findByText('Este município já tem prefeitura cadastrada.'),
    ).toBeInTheDocument();
  });

  it('new tenant with frozen admin cpf offers recovery', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    create
      .mockRejectedValueOnce(new ApiError(409, { code: 'cpf_unavailable' }))
      .mockResolvedValueOnce({ id: 'f0f0f0f0-f0f0-4f0f-8f0f-f0f0f0f0f0f0' } as never);
    sendCode.mockResolvedValue({
      challengeId: 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      maskedEmail: 'm***@antigo.com',
      retryAfterSeconds: 60,
    });
    recover.mockResolvedValue(undefined);
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));

    const panel = await screen.findByRole('region', { name: 'Conta bloqueada' });
    // O painel de recuperação substitui a mensagem de erro do campo (que manda falar com o suporte).
    expect(
      screen.queryByText(/Este CPF está numa conta bloqueada\. Fale com/),
    ).not.toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Recuperar conta antiga' }));
    // A prefeitura ainda não existe: a recuperação vai sem prefeitura.
    expect(sendCode).toHaveBeenCalledWith({ cpf: '52998224725', tenantId: null });
    await user.click(await within(panel).findByLabelText('Dígito 1 de 6'));
    await user.paste('123456');
    await user.click(within(panel).getByRole('button', { name: 'Recuperar conta' }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(recover).toHaveBeenCalledWith({
      challengeId: 'c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1',
      code: '123456',
      email: 'maria@sorocaba.sp.gov.br',
      tenantId: null,
    });
    expect(await screen.findByText('tela detalhe')).toBeInTheDocument();
  });

  it('shows municipality_not_found on the municipality field', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    create.mockRejectedValueOnce(new ApiError(422, { code: 'municipality_not_found' }));
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(
      await screen.findByText('Município não encontrado. Busque de novo.'),
    ).toBeInTheDocument();
  });

  it('requires the display name', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    await user.clear(screen.getByLabelText('Nome de exibição'));
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(await screen.findByText('Preencha este campo.')).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it('the keyboard chooses a municipality and skips taken ones', async () => {
    const user = userEvent.setup();
    search.mockResolvedValue({
      items: [
        { ibgeCode: '3552403', name: 'Sorocabana', state: 'SP', taken: true },
        { ibgeCode: '3552205', name: 'Sorocaba', state: 'SP', taken: false },
      ],
    });
    renderPage();
    const input = await screen.findByRole('combobox', { name: 'Buscar município (IBGE)' });
    await user.type(input, 'soro');
    await screen.findByRole('option', { name: /Sorocaba — SP/ });
    await user.keyboard('{ArrowDown}');
    expect(input).toHaveAttribute(
      'aria-activedescendant',
      screen.getByRole('option', { name: /Sorocaba — SP/ }).id,
    );
    await user.keyboard('{Enter}');
    expect(screen.getByLabelText('Nome de exibição')).toHaveValue('Prefeitura de Sorocaba');
  });

  it('shows the end date error and does not send', async () => {
    const user = userEvent.setup();
    renderPage();
    await pickMunicipality(user);
    await fillRest(user);
    await user.type(screen.getByLabelText('Fim da vigência'), '2026-10-01');
    await user.click(screen.getByRole('button', { name: 'Criar prefeitura' }));
    expect(
      await screen.findByText('O fim da vigência não pode ser antes do início.'),
    ).toBeInTheDocument();
    expect(create).not.toHaveBeenCalled();
  });

  it('cancel goes back to the list', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(await screen.findByText('tela lista')).toBeInTheDocument();
  });

  it('back arrow goes to the list', async () => {
    const user = userEvent.setup();
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Voltar' }));
    expect(await screen.findByText('tela lista')).toBeInTheDocument();
  });

  it('support users are redirected to the list', async () => {
    renderPage('support');
    expect(await screen.findByText('tela lista')).toBeInTheDocument();
  });
});
