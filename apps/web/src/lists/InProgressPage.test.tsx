import type { InProgressRow, OccurrenceDetail } from '@alocidadao/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NO_NEIGHBORHOOD } from '@alocidadao/shared';
import { api } from '../api';
import { InProgressPage } from './InProgressPage';
import { renderListPage, tenantId } from './test-render';
import { metaText } from '../test/meta-text';
import { neighborhoodOptions, pickNeighborhood } from '../test/neighborhood';

vi.mock('../api', () => ({
  api: {
    panelInProgress: vi.fn(),
    panelOccurrence: vi.fn(),
    panelCategoryOptions: vi.fn(),
    panelNeighborhoods: vi.fn(),
  },
}));

const panelInProgress = vi.mocked(api.panelInProgress);
const panelOccurrence = vi.mocked(api.panelOccurrence);

const holeId = '22222222-2222-4222-8222-222222222222';
const lightId = '11111111-1111-4111-8111-111111111111';
const holesCategory = '44444444-4444-4444-8444-444444444444';

const day = 86_400_000;
const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000).toISOString();

const rows: InProgressRow[] = [
  {
    occurrenceId: holeId,
    protocol: '2026-000123',
    categoryId: holesCategory,
    categoryName: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    address: 'Rua das Flores, 120',
    teamName: 'Equipe Pavimentação',
    workOrderStatus: 'in_execution',
    dueAt: new Date(Date.now() - 2 * day).toISOString(),
    statusSince: hoursAgo(50),
    route: {
      id: '77777777-7777-4777-8777-777777777777',
      name: 'Tapa-buracos Setor Sul',
      stopNumber: 2,
      stopCount: 5,
    },
  },
  {
    occurrenceId: lightId,
    protocol: '2026-000088',
    categoryId: '66666666-6666-4666-8666-666666666666',
    categoryName: 'Iluminação',
    icon: 'lightbulb',
    iconGroup: 'infrastructure',
    address: 'Av. Brasil, 1450',
    teamName: 'Equipe Elétrica',
    workOrderStatus: 'assigned',
    dueAt: null,
    statusSince: hoursAgo(5),
  },
];

function detail(): OccurrenceDetail {
  return {
    publication: null,
    id: holeId,
    status: 'in_progress',
    statusSince: hoursAgo(50),
    category: {
      id: holesCategory,
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 15,
      defaultDeadlineDays: 5,
      departmentId: '55555555-5555-4555-8555-555555555555',
      departmentName: 'Obras',
    },
    address: 'Rua das Flores, 120',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 1,
    requests: [],
    cancelledRequests: [],
    fieldReports: [],
    suggestions: [],
    activeWorkOrder: null,
  };
}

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
    ],
  });
  panelInProgress.mockImplementation(async (_tenant, params) => {
    let items = rows;
    if (params.categoryId) items = items.filter((r) => r.categoryId === params.categoryId);
    if (params.workOrderStatus) {
      items = items.filter((r) => r.workOrderStatus === params.workOrderStatus);
    }
    return { total: items.length, items };
  });
  panelOccurrence.mockResolvedValue(detail());
});

describe('in progress page', () => {
  it('in progress shows team, activity badge and overdue date in danger', async () => {
    renderListPage(<InProgressPage />, '/em-atendimento');
    await screen.findByText('2026-000123');
    const [hole, light] = screen.getAllByRole('row').slice(1) as [HTMLElement, HTMLElement];
    // Na coluna Equipe (desktop), embaixo da Atividade (tablet) e na linha de apoio do cartão
    // (celular); o CSS mostra uma.
    expect(within(hole).getAllByText('Equipe Pavimentação')).toHaveLength(3);
    expect(within(hole).getByText('Em execução')).toBeInTheDocument();
    // O tempo em atendimento vem embaixo do prazo, em todas as larguras.
    // Atrasada, o atraso já diz a urgência: "em atendimento há" só para as que estão no prazo (A304).
    expect(within(hole).queryByText(/^em atendimento há/)).toBeNull();
    // O prazo vai como texto ("Atrasada há N dias"), com a faixa de atraso.
    const due = within(hole).getByText(/^Atrasada (há \d+ dias?|hoje)$/);
    expect(due).toHaveAttribute('data-late', 'true');
    // Parada de roteiro: embaixo do selo; a avulsa não tem a linha.
    expect(
      within(hole).getByText(metaText('Parada 2 de 5 · Tapa-buracos Setor Sul')),
    ).toBeInTheDocument();
    expect(within(light).queryByText(/^Parada/)).not.toBeInTheDocument();
    expect(within(light).getByText('Atribuída')).toBeInTheDocument();
    // Sem prazo, diz em texto (e o tempo em atendimento continua embaixo).
    expect(within(light).getByText('Sem prazo')).toBeInTheDocument();
    expect(screen.getByText('2 ocorrências em atendimento')).toBeInTheDocument();
    expect(screen.getByText('Mostrando 2 de 2')).toBeInTheDocument();
    for (const header of ['Ocorrência', 'Local', 'Equipe', 'Atividade', 'Prazo']) {
      expect(screen.getByRole('columnheader', { name: header })).toBeInTheDocument();
    }
    expect(screen.queryByRole('columnheader', { name: 'Em atendimento' })).not.toBeInTheDocument();
  });

  it('clicking a row opens the full page of the occurrence (#47)', async () => {
    const user = renderListPage(<InProgressPage />, '/em-atendimento');
    const row = (await screen.findByText('2026-000123')).closest('tr') as HTMLElement;
    expect(row).toHaveAttribute('data-row-id', holeId);
    await user.click(row);
    expect(screen.getByTestId('location')).toHaveTextContent('/relatos/2026-000123');
  });

  it('the preview drawer (J/K, ?ocorrencia=) opens beside the list', async () => {
    renderListPage(<InProgressPage />, `/em-atendimento?ocorrencia=${holeId}`);
    const row = (await screen.findByText('2026-000123')).closest('tr') as HTMLElement;
    expect(
      await screen.findByRole('complementary', { name: 'Painel da ocorrência' }),
    ).toBeVisible();
    expect(panelOccurrence).toHaveBeenCalledWith(tenantId, holeId);
    // A gaveta fica ao lado da lista, que vira cartões para o Prazo não sumir.
    expect(row.closest('table')!.parentElement!.className).toMatch(/cards/);
    // No cartão, a equipe vai na linha de apoio (a coluna fica escondida pelo CSS): a cópia
    // embaixo da Atividade (do tablet) sai.
    expect(within(row).getAllByText(/^Equipe (Pavimentação|Elétrica)$/)).toHaveLength(2);
    // De 1280 para cima, a lista ao lado da gaveta é uma tabela compacta: só Ocorrência e Prazo
    // ficam sempre; a Atividade, a partir de 1440; Local e Equipe saem.
    const header = (name: string) => screen.getByRole('columnheader', { name }).className;
    expect(header('Local')).toMatch(/besideHide/);
    expect(header('Equipe')).toMatch(/besideHide/);
    expect(header('Atividade')).toMatch(/besideWide/);
    expect(header('Prazo')).not.toMatch(/beside/);
    // Sem a coluna Local, o endereço vai para a célula da ocorrência (como na fila e na Triagem).
    expect(within(row).getByTitle('Rua das Flores, 120')).toHaveTextContent('Rua das Flores, 120');
    expect(
      screen.getByRole('complementary', { name: 'Painel da ocorrência' }).parentElement!.className,
    ).toMatch(/beside/);
  });

  it('filters go through the api and the situation options are the active statuses', async () => {
    const user = renderListPage(<InProgressPage />, '/em-atendimento');
    const activity = await screen.findByLabelText('Situação');
    expect([...(activity as HTMLSelectElement).options].map((o) => o.text)).toEqual([
      'todas',
      'Atribuída',
      'Em execução',
      'Aguardando revisão',
      'Ajuste pedido',
      'Impedida',
    ]);
    await user.selectOptions(activity, 'assigned');
    expect(panelInProgress).toHaveBeenCalledWith(tenantId, { workOrderStatus: 'assigned' });
    expect(await screen.findByText('1 ocorrência em atendimento')).toBeInTheDocument();
  });

  it('empty list shows the empty text', async () => {
    panelInProgress.mockResolvedValue({ total: 0, items: [] });
    renderListPage(<InProgressPage />, '/em-atendimento');
    expect(await screen.findByText('Nenhuma ocorrência em atendimento.')).toBeInTheDocument();
  });

  it('sends neighborhood to the API', async () => {
    renderListPage(<InProgressPage />, '/em-atendimento');
    await screen.findByRole('button', { name: /^Bairro:/ });
    expect(await neighborhoodOptions()).toEqual(['todos', 'Centro', 'Vila Nova', 'Sem bairro']);
    await pickNeighborhood('Centro');
    expect(screen.getByTestId('location')).toHaveTextContent('bairro=Centro');
    await waitFor(() =>
      expect(panelInProgress).toHaveBeenCalledWith(
        tenantId,
        expect.objectContaining({ neighborhood: 'Centro' }),
      ),
    );
    await pickNeighborhood(NO_NEIGHBORHOOD);
    await waitFor(() =>
      expect(panelInProgress).toHaveBeenCalledWith(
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
    renderListPage(<InProgressPage />, '/em-atendimento?bairro=Centro');
    await waitFor(() => expect(panelInProgress).toHaveBeenCalled());
    expect(screen.queryByLabelText('Bairro')).not.toBeInTheDocument();
    for (const call of panelInProgress.mock.calls) {
      expect(call[1]).not.toHaveProperty('neighborhood');
    }
  });

  it('ignores ?bairro not in the tenant list', async () => {
    renderListPage(<InProgressPage />, '/em-atendimento?bairro=Inexistente');
    await screen.findByRole('button', { name: /^Bairro:/ });
    await waitFor(() => expect(panelInProgress).toHaveBeenCalled());
    expect(await neighborhoodOptions()).not.toContain('Inexistente');
    expect(screen.getByText('Bairro: todos')).toBeInTheDocument();
    for (const call of panelInProgress.mock.calls) {
      expect(call[1]).not.toHaveProperty('neighborhood');
    }
  });
});
