import type { RequestRow } from '@alocidadao/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_NEIGHBORHOOD } from '@alocidadao/shared';
import { api } from '../api';
import { RequestsPage } from './RequestsPage';
import { renderListPage, tenantId } from './test-render';
import { metaText } from '../test/meta-text';
import { neighborhoodOptions, pickNeighborhood } from '../test/neighborhood';

vi.mock('../api', () => ({
  api: {
    panelRequests: vi.fn(),
    panelOccurrence: vi.fn(),
    panelCategoryOptions: vi.fn(),
    panelNeighborhoods: vi.fn(),
  },
}));

const panelRequests = vi.mocked(api.panelRequests);

const holesCategory = '44444444-4444-4444-8444-444444444444';

const rows: RequestRow[] = [
  {
    requestId: 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    occurrenceId: '22222222-2222-4222-8222-222222222222',
    protocol: '2026-000123',
    categoryId: holesCategory,
    categoryName: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    address: 'Rua das Flores, 120',
    status: 'in_progress',
    createdAt: '2026-10-20T15:00:00.000Z',
    hasRisk: true,
  },
  {
    requestId: 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
    occurrenceId: '11111111-1111-4111-8111-111111111111',
    protocol: '2026-000088',
    categoryId: '66666666-6666-4666-8666-666666666666',
    categoryName: 'Iluminação',
    icon: 'lightbulb',
    iconGroup: 'infrastructure',
    address: null,
    status: 'open',
    createdAt: '2026-10-19T15:00:00.000Z',
    hasRisk: false,
  },
];

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.panelNeighborhoods).mockResolvedValue({
    items: ['Centro', 'Vila Nova'],
    source: 'tenant',
    openCounts: {},
  });
  vi.mocked(api.panelCategoryOptions).mockResolvedValue({
    items: [
      {
        id: holesCategory,
        name: 'Buraco na via',
        active: true,
        workflowId: null,
        workflowName: null,
      },
      {
        id: '66666666-6666-4666-8666-666666666666',
        name: 'Iluminação',
        active: true,
        workflowId: null,
        workflowName: null,
      },
      {
        id: '77777777-7777-4777-8777-777777777777',
        name: 'Zeladoria',
        active: true,
        workflowId: null,
        workflowName: null,
      },
    ],
  });
  panelRequests.mockImplementation(async (_tenant, params) => ({
    total: 120,
    page: params.page,
    pageSize: 50,
    items: rows,
  }));
});

describe('requests page', () => {
  it('category options come from the scope route, not from the rows', async () => {
    renderListPage(<RequestsPage />, '/solicitacoes');
    await screen.findByRole('row', { name: 'Abrir 2026-000123' });
    const select = screen.getByLabelText('Atividade') as HTMLSelectElement;
    expect([...select.options].map((o) => o.text)).toEqual([
      'todas',
      'Buraco na via',
      'Iluminação',
      'Zeladoria',
    ]);
  });

  it('requests page reads filters and page from the URL and resets the page on filter change', async () => {
    const user = renderListPage(
      <RequestsPage />,
      `/solicitacoes?status=open&categoria=${holesCategory}&periodo=7&q=flores&pagina=2`,
    );
    await screen.findByRole('row', { name: 'Abrir 2026-000123' });
    expect(panelRequests).toHaveBeenCalledWith(tenantId, {
      status: 'open',
      categoryId: holesCategory,
      days: 7,
      q: 'flores',
      page: 2,
    });
    expect(screen.getByText(metaText('120 relatos · últimos 7 dias'))).toBeInTheDocument();
    expect(screen.getByLabelText('Buscar endereço ou protocolo')).toHaveValue('flores');

    await user.selectOptions(screen.getByLabelText('Status'), 'completed');
    const location = screen.getByTestId('location').textContent ?? '';
    expect(location).toContain('status=completed');
    expect(location).not.toContain('pagina');
    expect(location).toContain('periodo=7');
  });

  it('clear filters keeps the search term and shows only with an active filter', async () => {
    const user = renderListPage(
      <RequestsPage />,
      `/solicitacoes?status=open&categoria=${holesCategory}&periodo=7&q=flores`,
    );
    await screen.findByRole('row', { name: 'Abrir 2026-000123' });
    await user.click(screen.getByRole('button', { name: 'Limpar filtros' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/solicitacoes\?q=flores$/);
    expect(screen.queryByRole('button', { name: 'Limpar filtros' })).not.toBeInTheDocument();
  });

  it('a failed load offers to try again and the retry brings the rows', async () => {
    panelRequests.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const user = renderListPage(<RequestsPage />, '/solicitacoes');
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('row', { name: 'Abrir 2026-000123' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Tentar de novo' })).not.toBeInTheDocument();
  });

  it('requests footer shows the range and disables the ends', async () => {
    // Uma página cheia tem 50 linhas; a última, o que sobra.
    panelRequests.mockImplementation(async (_tenant, params) => {
      const count = Math.min(50, 120 - (params.page - 1) * 50);
      const items = Array.from({ length: count }, (_, index) => ({
        ...rows[0]!,
        requestId: `00000000-0000-4000-8000-${String(params.page * 100 + index).padStart(12, '0')}`,
      }));
      return { total: 120, page: params.page, pageSize: 50, items };
    });
    const user = renderListPage(<RequestsPage />, '/solicitacoes');
    expect(await screen.findByText('1–50 de 120')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(screen.getByTestId('location')).toHaveTextContent('?pagina=2');
    expect(await screen.findByText('51–100 de 120')).toBeInTheDocument();
    // O foco volta ao começo da lista, que diz a página ao leitor de tela.
    expect(screen.getByRole('region', { name: 'Relatos, página 2 de 3' })).toHaveFocus();
    await user.click(screen.getByRole('button', { name: 'Próxima' }));
    expect(await screen.findByText('101–120 de 120')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Próxima' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Anterior' })).toBeEnabled();
  });

  it('page beyond the last goes back to the last page', async () => {
    panelRequests.mockImplementation(async (_tenant, params) => ({
      total: 120,
      page: params.page,
      pageSize: 50,
      items: params.page > 3 ? [] : rows,
    }));
    renderListPage(<RequestsPage />, '/solicitacoes?pagina=9');
    await screen.findByRole('row', { name: 'Abrir 2026-000123' });
    expect(screen.getByTestId('location')).toHaveTextContent('?pagina=3');
  });

  it('shows status badge and date, and the default period is all time', async () => {
    renderListPage(<RequestsPage />, '/solicitacoes');
    const row = (await screen.findByRole('row', { name: 'Abrir 2026-000123' })).closest(
      'tr',
    ) as HTMLElement;
    expect(within(row).getAllByText('Em atendimento')[0]).toBeInTheDocument();
    expect(within(row).getAllByText('20 out 2026')[0]).toBeInTheDocument();
    expect(panelRequests).toHaveBeenCalledWith(tenantId, { days: null, q: '', page: 1 });
    expect(screen.getByText(metaText('120 relatos · todo o período'))).toBeInTheDocument();
  });

  it('o relato que indicou risco mostra o selo "Risco"; o outro, não', async () => {
    renderListPage(<RequestsPage />, '/solicitacoes');
    const risky = (await screen.findByRole('row', { name: 'Abrir 2026-000123' })).closest(
      'tr',
    ) as HTMLElement;
    expect(within(risky).getByText('Risco')).toBeInTheDocument();
    const calm = screen.getByRole('row', { name: 'Abrir 2026-000088' });
    expect(within(calm).queryByText('Risco')).toBeNull();
  });

  it('relato cancelado não leva o selo "Risco", como no risco da ocorrência', async () => {
    panelRequests.mockResolvedValue({
      total: 1,
      page: 1,
      pageSize: 50,
      items: [{ ...rows[0]!, status: 'cancelled', hasRisk: true }],
    });
    renderListPage(<RequestsPage />, '/solicitacoes');
    const row = (await screen.findByRole('row', { name: 'Abrir 2026-000123' })).closest(
      'tr',
    ) as HTMLElement;
    expect(within(row).queryByText('Risco')).toBeNull();
  });

  it('requests table never shows citizen data', async () => {
    renderListPage(<RequestsPage />, '/solicitacoes');
    await screen.findByRole('row', { name: 'Abrir 2026-000123' });
    const headers = screen.getAllByRole('columnheader').map((h) => h.textContent);
    expect(headers).toEqual([
      'Protocolo',
      'Atividade',
      'Local',
      'Status para o cidadão',
      'Data do relato',
      // Coluna da ação de linha ("Abrir"), com nome só para leitor de tela.
      'Ações',
    ]);
  });

  it('empty result says nothing was registered, without a way out to offer', async () => {
    panelRequests.mockResolvedValue({ total: 0, page: 1, pageSize: 50, items: [] });
    renderListPage(<RequestsPage />, '/solicitacoes?periodo=todo');
    expect(await screen.findByText('Nenhum relato registrado ainda.')).toBeInTheDocument();
    expect(screen.getByText(metaText('0 relatos · todo o período'))).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Limpar/ })).not.toBeInTheDocument();
  });

  it('empty search names the term and clears only what is set', async () => {
    panelRequests.mockResolvedValue({ total: 0, page: 1, pageSize: 50, items: [] });
    const user = renderListPage(<RequestsPage />, '/solicitacoes?q=zzzz');
    expect(await screen.findByText(/^Nenhum relato para “zzzz”\.$/)).toBeInTheDocument();
    // O leitor de tela ouve o resultado pela região viva.
    expect(screen.getByText('Nenhum relato encontrado.')).toHaveAttribute('role', 'status');
    expect(
      screen.getByText('Busque pelo número do protocolo (7 ou 2026-000007) ou pelo endereço.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/solicitacoes$/);
    expect(screen.getByLabelText('Buscar endereço ou protocolo')).toHaveValue('');
  });

  it('empty search with filters names both and clears both', async () => {
    panelRequests.mockResolvedValue({ total: 0, page: 1, pageSize: 50, items: [] });
    const user = renderListPage(<RequestsPage />, '/solicitacoes?q=zzzz&status=open');
    expect(
      await screen.findByText(/^Nenhum relato para “zzzz” com estes filtros\.$/),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Limpar busca e filtros' }));
    expect(screen.getByTestId('location')).toHaveTextContent(/^\/solicitacoes$/);
  });

  it('empty filters keep their sentence and offer to clear them', async () => {
    panelRequests.mockResolvedValue({ total: 0, page: 1, pageSize: 50, items: [] });
    renderListPage(<RequestsPage />, '/solicitacoes?status=open');
    expect(await screen.findByText('Nenhum relato com estes filtros.')).toBeInTheDocument();
    // O da linha de filtros e o do vazio fazem a mesma coisa.
    expect(screen.getAllByRole('button', { name: 'Limpar filtros' })).toHaveLength(2);
  });

  it('sends neighborhood to the API', async () => {
    renderListPage(<RequestsPage />, '/solicitacoes');
    await screen.findByRole('button', { name: /^Bairro:/ });
    expect(await neighborhoodOptions()).toEqual(['todos', 'Centro', 'Vila Nova', 'Sem bairro']);
    await pickNeighborhood('Centro');
    expect(screen.getByTestId('location')).toHaveTextContent('bairro=Centro');
    await waitFor(() =>
      expect(panelRequests).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ neighborhood: 'Centro' }),
      ),
    );
    await pickNeighborhood(NO_NEIGHBORHOOD);
    await waitFor(() =>
      expect(panelRequests).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ neighborhood: NO_NEIGHBORHOOD }),
      ),
    );
  });

  it('hides the filter and ignores ?bairro when the tenant has no neighborhoods', async () => {
    vi.mocked(api.panelNeighborhoods).mockResolvedValue({
      items: [],
      source: null,
      openCounts: {},
    });
    renderListPage(<RequestsPage />, '/solicitacoes?bairro=Centro');
    await waitFor(() => expect(panelRequests).toHaveBeenCalled());
    expect(screen.queryByLabelText('Bairro')).not.toBeInTheDocument();
    for (const call of panelRequests.mock.calls) {
      expect(call[1]).not.toHaveProperty('neighborhood');
    }
  });

  it('ignores ?bairro not in the tenant list', async () => {
    renderListPage(<RequestsPage />, '/solicitacoes?bairro=Inexistente');
    await screen.findByRole('button', { name: /^Bairro:/ });
    await waitFor(() => expect(panelRequests).toHaveBeenCalled());
    expect(await neighborhoodOptions()).not.toContain('Inexistente');
    expect(screen.getByText('Bairro: todos')).toBeInTheDocument();
    for (const call of panelRequests.mock.calls) {
      expect(call[1]).not.toHaveProperty('neighborhood');
    }
  });
});
