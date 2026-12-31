import type { PanelContext, StationQueueResponse } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { StationQueuePage } from './StationQueuePage';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({
  api: {
    panelStationQueue: vi.fn(),
    panelOccurrence: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
  },
}));

const stationQueue = vi.mocked(api.panelStationQueue);

const tenantId = '11111111-1111-4111-8111-111111111111';
const centralId = '22222222-2222-4222-8222-222222222222';
const obrasId = '33333333-3333-4333-8333-333333333333';
const occId = '44444444-4444-4444-8444-444444444444';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura Teste', status: 'active', bounds: null },
  user: { id: '55555555-5555-4555-8555-555555555555', name: 'Ana Gestora' },
  role: 'manager',
  departments: [
    { id: centralId, name: 'Central 156' },
    { id: obrasId, name: 'Obras' },
  ],
};

/** A ordem padrão vai sempre para a API (#49). */
const OPENED_DESC = { sort: 'opened', order: 'desc' };

const sampleQueue: StationQueueResponse = {
  stationId: centralId,
  stationName: 'Central 156',
  total: 1,
  items: [
    {
      occurrenceId: occId,
      protocol: '2026-000999',
      categoryId: '66666666-6666-4666-8666-666666666666',
      categoryName: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      address: 'Av. Principal, 45',
      workflowName: 'Buraco 3 Postos',
      stepId: '77777777-7777-4777-8777-777777777777',
      stepKey: 'triagem_central',
      stepName: 'Triagem na Central',
      stepType: 'review',
      stepDueAt: new Date(Date.now() + 2 * 86_400_000).toISOString(),
      enteredAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      openedAt: new Date(Date.now() - 5 * 3_600_000).toISOString(),
      requestCount: 2,
      hasRisk: false,
      activeWorkOrder: null,
    },
  ],
};

function LocationProbe() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

function renderQueue() {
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
        <PanelValueContext.Provider value={{ tenantId, context, counts: undefined, support: null }}>
          <ToastProvider>
            <MemoryRouter initialEntries={['/fila']}>
              <Routes>
                <Route
                  path="/fila"
                  element={
                    <>
                      <StationQueuePage />
                      <LocationProbe />
                    </>
                  }
                />
              </Routes>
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
  stationQueue.mockResolvedValue(sampleQueue);
});

describe('StationQueuePage', () => {
  it('the stage line shows the team, without the step type or a repeated situation', async () => {
    stationQueue.mockResolvedValue({
      ...sampleQueue,
      items: [
        {
          ...sampleQueue.items[0]!,
          stepName: 'Revisão',
          activeWorkOrder: {
            id: '88888888-8888-4888-8888-888888888888',
            status: 'awaiting_review',
            teamName: 'Equipe Obras – Centro',
          },
        },
      ],
    });
    renderQueue();
    // A etapa "Revisão" já diz a situação: embaixo, só a equipe.
    expect(await screen.findByText('Equipe Obras – Centro')).toBeVisible();
    expect(screen.queryByText(/Análise|Aguardando revisão/)).not.toBeInTheDocument();
  });

  it('a ocorrência com risco mostra o selo "Risco" na fila', async () => {
    stationQueue.mockResolvedValue({
      ...sampleQueue,
      items: [{ ...sampleQueue.items[0]!, hasRisk: true }],
    });
    renderQueue();
    expect(await screen.findByText('Risco')).toBeVisible();
  });

  it('mostra a abertura e ordena pelos títulos, com a ordem anunciada (#49)', async () => {
    const user = renderQueue();
    expect(await screen.findByText(/· há 5 h$/)).toBeVisible();
    const due = screen.getByRole('button', { name: 'Ordenar por prazo' });
    expect(
      screen.getByRole('button', { name: 'Ocorrência, ordenar por abertura' }).closest('th'),
    ).toHaveAttribute('aria-sort', 'descending');
    expect(due.closest('th')).not.toHaveAttribute('aria-sort');

    await user.click(due);
    expect(stationQueue).toHaveBeenCalledWith(tenantId, centralId, {
      sort: 'due',
      order: 'asc',
    });
    expect(due.closest('th')).toHaveAttribute('aria-sort', 'ascending');
    expect(screen.getByText('Ordenado por prazo, mais próximos primeiro')).toHaveAttribute(
      'role',
      'status',
    );

    // O segundo clique inverte.
    await user.click(due);
    expect(stationQueue).toHaveBeenCalledWith(tenantId, centralId, {
      sort: 'due',
      order: 'desc',
    });
    expect(due.closest('th')).toHaveAttribute('aria-sort', 'descending');
  });

  it('a ordem fica ao trocar o filtro, e o selo "Mais atrasada" some só no prazo mais próximo (#49)', async () => {
    const day = 86_400_000;
    const late = (n: number, daysLate: number) => ({
      ...sampleQueue.items[0]!,
      occurrenceId: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`,
      protocol: `2026-00010${n}`,
      stepDueAt: new Date(Date.now() - daysLate * day).toISOString(),
      openedAt: new Date(Date.now() - (n + 20) * day).toISOString(),
    });
    stationQueue.mockResolvedValue({
      ...sampleQueue,
      total: 5,
      items: [late(1, 9), late(2, 3), late(3, 2), late(4, 1), late(5, 1)],
    });
    const user = renderQueue();
    // Pela abertura, a mais atrasada não está no topo: o selo a aponta.
    expect(await screen.findAllByText('Mais atrasada')).not.toHaveLength(0);

    await user.click(screen.getByRole('button', { name: 'Ordenar por prazo' }));
    await waitFor(() => expect(screen.queryByText('Mais atrasada')).not.toBeInTheDocument());
    expect(screen.getByTestId('location')).toHaveTextContent('ordem=prazo');

    await user.selectOptions(screen.getByLabelText('Onde está'), 'field');
    expect(screen.getByTestId('location')).toHaveTextContent('tipo=field&ordem=prazo');

    // Prazo mais distante primeiro: as mais atrasadas vão para o fim, e o selo volta.
    await user.click(screen.getByRole('button', { name: 'Ordenar por prazo' }));
    expect(screen.getByTestId('location')).toHaveTextContent('ordem=prazo&sentido=desc');
    expect(await screen.findAllByText('Mais atrasada')).not.toHaveLength(0);
  });

  it('loads the default station queue and allows switching station', async () => {
    const user = renderQueue();
    expect(await screen.findByText('Triagem na Central')).toBeVisible();
    // Na coluna Local e, para o tablet estreito e a tabela compacta, embaixo do protocolo.
    expect(screen.getAllByText('Av. Principal, 45')[0]).toBeVisible();
    expect(stationQueue).toHaveBeenCalledWith(tenantId, centralId, OPENED_DESC);

    stationQueue.mockResolvedValueOnce({
      stationId: obrasId,
      stationName: 'Obras',
      total: 0,
      items: [],
    });

    await user.selectOptions(screen.getByLabelText('Secretaria'), obrasId);
    expect(await screen.findByText(/Nenhuma ocorrência na fila desta secretaria/)).toBeVisible();
    expect(stationQueue).toHaveBeenLastCalledWith(tenantId, obrasId, OPENED_DESC);
  });

  it('opens on all stations, merged by opening, and a station shows its share', async () => {
    const obrasItem = {
      ...sampleQueue.items[0]!,
      occurrenceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      protocol: '2026-000099',
      stepDueAt: new Date(Date.now() - 86_400_000).toISOString(),
      openedAt: new Date(Date.now() - 3_600_000).toISOString(),
    };
    stationQueue.mockImplementation(async (_tenant, stationId) =>
      stationId === obrasId
        ? { ...sampleQueue, stationId: obrasId, stationName: 'Obras', total: 1, items: [obrasItem] }
        : { ...sampleQueue, total: 1 },
    );
    const user = renderQueue();
    // O menu soma os postos; a fila abre em todos e a lista bate com a soma.
    expect(
      await screen.findByText(metaText(/^Todas as secretarias · 2 ocorrências com as secretarias/)),
    ).toBeVisible();
    const select = screen.getByLabelText('Secretaria');
    // O resumo do filtro concorda com "secretaria".
    expect(screen.getByText('Secretaria: todas')).toBeVisible();
    expect(
      within(select).getByRole('option', { name: 'Todas as secretarias · 2' }),
    ).toBeInTheDocument();
    expect(within(select).getByRole('option', { name: 'Central 156 · 1' })).toBeInTheDocument();
    // A aberta mais recentemente primeiro (#49), com o posto sob o local.
    const protocols = screen.getAllByText(/^2026-000\d{3}$/).map((el) => el.textContent);
    expect(protocols).toEqual(['2026-000099', '2026-000999']);
    expect(screen.getAllByText('Secretaria: Obras').length).toBeGreaterThan(0);

    await user.selectOptions(select, obrasId);
    expect(
      await screen.findByText(metaText(/^Obras · 1 de 2 ocorrências das suas secretarias/)),
    ).toBeVisible();
    // Na versão curta do celular baixo, a secretaria escolhida segue junto das atrasadas.
    expect(screen.getByText(/^Obras · 1 atrasada, há/)).toHaveAttribute('aria-hidden', 'true');
  });

  it('em todas as secretarias, a junção segue a ordem escolhida (#49)', async () => {
    const obrasItem = {
      ...sampleQueue.items[0]!,
      occurrenceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      protocol: '2026-000099',
      // Aberta antes, mas vence antes.
      stepDueAt: new Date(Date.now() - 86_400_000).toISOString(),
      openedAt: new Date(Date.now() - 10 * 3_600_000).toISOString(),
    };
    stationQueue.mockImplementation(async (_tenant, stationId) =>
      stationId === obrasId
        ? { ...sampleQueue, stationId: obrasId, stationName: 'Obras', total: 1, items: [obrasItem] }
        : { ...sampleQueue, total: 1 },
    );
    const user = renderQueue();
    const protocols = () => screen.getAllByText(/^2026-000\d{3}$/).map((el) => el.textContent);
    await screen.findByText(metaText(/^Todas as secretarias · 2 ocorrências/));
    expect(protocols()).toEqual(['2026-000999', '2026-000099']);
    await user.click(screen.getByRole('button', { name: 'Ordenar por prazo' }));
    await waitFor(() => expect(protocols()).toEqual(['2026-000099', '2026-000999']));
  });
});
