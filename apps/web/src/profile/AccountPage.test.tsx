import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { renderAdminPage } from '../test/render-page';
import { AccountPage } from './AccountPage';

vi.mock('../api', () => ({ api: { me: vi.fn() } }));

const me = vi.mocked(api.me);

beforeEach(() => {
  vi.resetAllMocks();
  me.mockResolvedValue({
    id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b',
    name: 'Rita Campos',
    phone: null,
    email: 'rita@prefeitura.gov.br',
    platformRole: null,
    termsAccepted: true,
    agentTenants: [],
    panelTenants: [],
  });
});

describe('AccountPage (A258)', () => {
  it('shows the e-mail that receives the code and who changes it, for a manager', async () => {
    renderAdminPage(<AccountPage />, '/minha-conta', 'manager');

    expect(await screen.findByRole('heading', { name: 'Minha conta' })).toBeInTheDocument();
    const data = screen.getByRole('region', { name: 'Seus dados' });
    expect(await within(data).findByText('rita@prefeitura.gov.br')).toBeInTheDocument();
    expect(within(data).getByText('E-mail (recebe o código de entrada)')).toBeInTheDocument();
    expect(within(data).getByText('Gestor')).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Para alterar' })).toHaveTextContent(
      'Nome, e-mail e secretarias são alterados pelo admin da prefeitura',
    );
  });

  it('points the tenant admin to the support channel', async () => {
    renderAdminPage(<AccountPage />, '/minha-conta');

    const change = await screen.findByRole('region', { name: 'Para alterar' });
    expect(within(change).getByRole('link', { name: /^WhatsApp / })).toBeInTheDocument();
    expect(
      within(change).getByRole('link', { name: 'Equipes e agentes › Gestores' }),
    ).toHaveAttribute('href', '/equipes/gestores');
    expect(screen.getByRole('region', { name: 'Secretarias' })).toHaveTextContent('Todas');
  });
});
