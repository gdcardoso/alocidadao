import type { TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { ContractTab } from './ContractTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeUpdateContract: vi.fn(),
  },
}));

const updateContract = vi.mocked(api.backofficeUpdateContract);

const id = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';

const tenant = {
  id,
  displayName: 'Prefeitura de São Paulo',
  centralPhone: '156',
  contract: {
    plan: 'complete',
    includedPanelUsers: 50,
    startsOn: '2026-11-01',
    endsOn: '2027-10-31',
  },
} as unknown as TenantDetail;

function renderTab(isAdmin = true, value: TenantDetail = tenant) {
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
          <ContractTab tenant={value} isAdmin={isAdmin} />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
});

describe('ContractTab', () => {
  it('saves the edited contract and shows the toast', async () => {
    updateContract.mockResolvedValue(tenant);
    renderTab();
    const user = userEvent.setup();
    const name = screen.getByLabelText('Nome de exibição');
    await user.clear(name);
    await user.type(name, 'Prefeitura Nova');
    const included = screen.getByLabelText('Agentes e gestores incluídos');
    await user.clear(included);
    await user.type(included, '80');
    await user.clear(screen.getByLabelText('Fim da vigência'));
    await user.click(screen.getByRole('button', { name: 'Salvar contrato' }));
    expect(updateContract).toHaveBeenCalledWith(id, {
      displayName: 'Prefeitura Nova',
      centralPhone: '156',
      plan: 'complete',
      startsOn: '2026-11-01',
      endsOn: null,
      includedPanelUsers: 80,
    });
    expect(await screen.findByText('Alterações salvas.')).toBeInTheDocument();
  });

  it('each card has its own save button, both saving the whole tab (A292)', async () => {
    updateContract.mockResolvedValue(tenant);
    renderTab();
    const user = userEvent.setup();
    expect(screen.getByRole('heading', { name: 'Prefeitura' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Contrato' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Salvar dados' }));
    expect(updateContract).toHaveBeenCalledTimes(1);
    // Os bairros foram para Configuração › Parâmetros.
    expect(screen.queryByLabelText('Arquivo de bairros')).toBeNull();
  });

  it('validates the dates and included users like the signup form', async () => {
    renderTab();
    const user = userEvent.setup();
    const included = screen.getByLabelText('Agentes e gestores incluídos');
    await user.clear(included);
    await user.type(included, '0');
    fireEnds('01/10/2026');
    await user.click(screen.getByRole('button', { name: 'Salvar contrato' }));
    expect(screen.getByText('Informe de 1 a 10000.')).toBeInTheDocument();
    expect(screen.getByText('O fim da vigência não pode ser antes do início.')).toBeInTheDocument();
    expect(updateContract).not.toHaveBeenCalled();
  });
});

function fireEnds(value: string) {
  const input = screen.getByLabelText('Fim da vigência') as HTMLInputElement;
  // `userEvent.type` em campo de data é frágil: define o valor como o navegador faria.
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!;
  setter.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
