import type { PanelSearchResult } from '@alocidadao/shared';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { renderListPage } from '../lists/test-render';
import { SearchBox } from './SearchBox';

vi.mock('../api', () => ({ api: { panelSearch: vi.fn() } }));
const panelSearch = vi.mocked(api.panelSearch);

function result(id: string, protocol: string, status: PanelSearchResult['status']) {
  return {
    occurrenceId: id,
    protocol,
    categoryName: 'Buraco na via',
    address: 'Rua das Flores, 120',
    location: { lat: -23.55, lng: -46.63 },
    status,
  } satisfies PanelSearchResult;
}

beforeEach(() => {
  vi.resetAllMocks();
  panelSearch.mockResolvedValue({
    items: [
      result('11111111-1111-4111-8111-111111111111', '2026-000001', 'completed'),
      result('22222222-2222-4222-8222-222222222222', '2026-000002', 'in_progress'),
      result('33333333-3333-4333-8333-333333333333', '2026-000003', 'triage'),
    ],
  });
});

describe('search box', () => {
  it('search result shows the status badge', async () => {
    const user = renderListPage(<SearchBox onSelect={vi.fn()} />, '/mapa');
    await user.type(screen.getByRole('combobox'), '2026');
    const options = await screen.findAllByRole('option');
    // A ordem é a da API.
    expect(options[0]).toHaveTextContent('2026-000001');
    expect(within(options[0]!).getByText('Concluída')).toBeInTheDocument();
    expect(within(options[1]!).getByText('Em atendimento')).toBeInTheDocument();
    expect(within(options[2]!).getByText('Na triagem')).toBeInTheDocument();
  });

  it('o relato cancelado achado pelo protocolo diz que foi cancelado', async () => {
    panelSearch.mockResolvedValue({
      items: [
        {
          ...result('44444444-4444-4444-8444-444444444444', '2026-000020', 'in_progress'),
          requestCancelled: true,
        },
      ],
    });
    const user = renderListPage(<SearchBox onSelect={vi.fn()} />, '/mapa');
    await user.type(screen.getByRole('combobox'), '20');
    const [option] = await screen.findAllByRole('option');
    expect(option).toHaveTextContent('2026-000020 (relato cancelado) · Buraco na via');
    expect(within(option!).getByText('Em atendimento')).toBeInTheDocument();
  });

  it('com a ocorrência cancelada, só o selo diz', async () => {
    panelSearch.mockResolvedValue({
      items: [
        {
          ...result('44444444-4444-4444-8444-444444444444', '2026-000020', 'cancelled'),
          requestCancelled: true,
        },
      ],
    });
    const user = renderListPage(<SearchBox onSelect={vi.fn()} />, '/mapa');
    await user.type(screen.getByRole('combobox'), '20');
    const [option] = await screen.findAllByRole('option');
    expect(option).not.toHaveTextContent('relato cancelado');
    expect(within(option!).getByText('Cancelada')).toBeInTheDocument();
  });

  it('sem resultado, diz que basta o número do protocolo ou o endereço', async () => {
    panelSearch.mockResolvedValue({ items: [] });
    const user = renderListPage(<SearchBox onSelect={vi.fn()} />, '/mapa');
    await user.type(screen.getByRole('combobox'), 'zzz');
    expect(await screen.findByText(/Nada encontrado para “zzz”/)).toBeInTheDocument();
    expect(
      screen.getByText('Busque pelo número do protocolo (7 ou 2026-000007) ou pelo endereço.'),
    ).toBeInTheDocument();
  });

  it('número que só achou endereços avisa que não há protocolo com ele', async () => {
    panelSearch.mockResolvedValue({
      items: [result('55555555-5555-4555-8555-555555555555', '2026-000003', 'triage')],
    });
    const user = renderListPage(<SearchBox onSelect={vi.fn()} />, '/mapa');
    await user.type(screen.getByRole('combobox'), '120');
    expect(
      await screen.findByText('Nenhum protocolo com o número 120. Endereços com “120”:'),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('option')).toHaveLength(1);
  });
});
