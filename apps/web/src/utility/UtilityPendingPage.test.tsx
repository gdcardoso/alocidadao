import type { OccurrenceDetail, UtilityPendingItem } from '@alocidadao/shared';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { renderListPage, tenantId } from '../lists/test-render';
import { UtilityPendingPage } from './UtilityPendingPage';

vi.mock('../api', () => ({
  api: {
    panelUtilityPending: vi.fn(),
    panelOccurrence: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
  },
}));

const panelUtilityPending = vi.mocked(api.panelUtilityPending);
const panelOccurrence = vi.mocked(api.panelOccurrence);

const holeId = '22222222-2222-4222-8222-222222222222';
const day = 86_400_000;

const rows: UtilityPendingItem[] = [
  {
    occurrenceId: holeId,
    protocol: '2026-000123',
    categoryId: '44444444-4444-4444-8444-444444444444',
    categoryName: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    address: 'Rua 1137, 85',
    departmentName: 'Obras',
    pendingSince: new Date(Date.now() - 16 * day).toISOString(),
    openedAt: new Date(Date.now() - 16 * day).toISOString(),
    requestCount: 2,
  },
];

function detail(): OccurrenceDetail {
  return {
    publication: null,
    id: holeId,
    status: 'pending_utility',
    statusSince: new Date(Date.now() - 16 * day).toISOString(),
    category: {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 30,
      defaultDeadlineDays: 5,
      departmentId: '55555555-5555-4555-8555-555555555555',
      departmentName: 'Obras',
    },
    address: 'Rua 1137, 85',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 2,
    requests: [],
    cancelledRequests: [],
    suggestions: [],
    activeWorkOrder: null,
    fieldReports: [],
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  panelUtilityPending.mockResolvedValue({ total: rows.length, items: rows });
  panelOccurrence.mockResolvedValue(detail());
});

describe('aba Concessionária (#14)', () => {
  it('mostra a abertura e inverte a ordem pelo título Ocorrência (#49)', async () => {
    const user = renderListPage(<UtilityPendingPage />, '/concessionaria');
    await screen.findByText('2026-000123');
    expect(screen.getByText(/ · há 16 dias$/)).toBeInTheDocument();
    expect(panelUtilityPending).toHaveBeenLastCalledWith(tenantId, {
      sort: 'opened',
      order: 'desc',
    });
    const header = screen.getByRole('button', { name: 'Ocorrência, ordenar por abertura' });
    expect(header.closest('th')).toHaveAttribute('aria-sort', 'descending');
    await user.click(header);
    expect(panelUtilityPending).toHaveBeenLastCalledWith(tenantId, {
      sort: 'opened',
      order: 'asc',
    });
    expect(screen.getByTestId('location')).toHaveTextContent('sentido=asc');
    expect(
      screen.getByRole('button', { name: 'Ocorrência, ordenar por abertura' }).closest('th'),
    ).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByText('Ordenado por abertura, mais antigas primeiro')).toHaveAttribute(
      'role',
      'status',
    );
    // A tabela não sai da tela enquanto a nova ordem chega.
    expect(screen.getByText('2026-000123')).toBeInTheDocument();
  });

  it('lista as pendentes com secretaria, há quanto tempo esperam e os relatos', async () => {
    renderListPage(<UtilityPendingPage />, '/concessionaria');
    await screen.findByText('2026-000123');
    const [row] = screen.getAllByRole('row').slice(1) as [HTMLElement];
    expect(within(row).getByText('Obras')).toBeInTheDocument();
    expect(within(row).getByText('há 16 dias')).toBeInTheDocument();
    expect(within(row).getByText('2 relatos')).toBeInTheDocument();
    expect(
      screen.getByText('1 ocorrência aguarda a concessionária responsável.'),
    ).toBeInTheDocument();
    for (const header of ['Ocorrência', 'Local', 'Secretaria', 'Pendente']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    // Sem prazo: nada de "Atrasada".
    expect(screen.queryByText(/Atrasada/)).not.toBeInTheDocument();
  });

  it('clicar na linha abre a tela cheia da ocorrência (#47)', async () => {
    const user = renderListPage(<UtilityPendingPage />, '/concessionaria');
    const row = (await screen.findByText('2026-000123')).closest('tr') as HTMLElement;
    await user.click(row);
    expect(screen.getByTestId('location')).toHaveTextContent('/relatos/2026-000123');
  });

  it('J abre a prévia na gaveta, com a ocorrência', async () => {
    const user = renderListPage(<UtilityPendingPage />, '/concessionaria');
    await screen.findByText('2026-000123');
    await user.keyboard('j');
    expect(screen.getByTestId('location')).toHaveTextContent(`?ocorrencia=${holeId}`);
    expect(
      await screen.findByRole('complementary', { name: 'Painel da ocorrência' }),
    ).toBeVisible();
    expect(panelOccurrence).toHaveBeenCalledWith(tenantId, holeId);
  });

  it('abre a gaveta pelo link do sino', async () => {
    renderListPage(<UtilityPendingPage />, `/concessionaria?ocorrencia=${holeId}`);
    expect(
      await screen.findByRole('complementary', { name: 'Painel da ocorrência' }),
    ).toBeVisible();
  });

  it('sem pendentes, fecha o ciclo com "Tudo em dia"', async () => {
    panelUtilityPending.mockResolvedValue({ total: 0, items: [] });
    renderListPage(<UtilityPendingPage />, '/concessionaria');
    expect(await screen.findByRole('heading', { name: 'Tudo em dia' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma ocorrência aguarda a concessionária.')).toBeInTheDocument();
    // O subtítulo não diz "0 ocorrências aguardam".
    expect(screen.getByText('Nenhuma ocorrência aguarda concessionária.')).toBeInTheDocument();
  });

  it('erro de rede mostra a mensagem com "Tentar de novo"', async () => {
    panelUtilityPending.mockRejectedValue(new TypeError('Failed to fetch'));
    renderListPage(<UtilityPendingPage />, '/concessionaria');
    expect(await screen.findByRole('button', { name: /Tentar de novo/ })).toBeInTheDocument();
  });
});
