import type { PanelContext, StationQueueResponse } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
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
      openedAt: new Date(Date.now() - 3 * 3_600_000).toISOString(),
      requestCount: 2,
      hasRisk: false,
      activeWorkOrder: null,
    },
  ],
};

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
                <Route path="/fila" element={<StationQueuePage />} />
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

  it('loads the default station queue and allows switching station', async () => {
    const user = renderQueue();
    expect(await screen.findByText('Triagem na Central')).toBeVisible();
    // Na coluna Local e, para o tablet estreito e a tabela compacta, embaixo do protocolo.
    expect(screen.getAllByText('Av. Principal, 45')[0]).toBeVisible();
    expect(stationQueue).toHaveBeenCalledWith(tenantId, centralId, {});

    stationQueue.mockResolvedValueOnce({
      stationId: obrasId,
      stationName: 'Obras',
      total: 0,
      items: [],
    });

    await user.selectOptions(screen.getByLabelText('Secretaria'), obrasId);
    expect(await screen.findByText(/Nenhuma ocorrência na fila desta secretaria/)).toBeVisible();
    expect(stationQueue).toHaveBeenLastCalledWith(tenantId, obrasId, {});
  });

  it('opens on all stations, merged by due date, and a station shows its share', async () => {
    const obrasItem = {
      ...sampleQueue.items[0]!,
      occurrenceId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      protocol: '2026-000099',
      stepDueAt: new Date(Date.now() - 86_400_000).toISOString(),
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
    // Vencida primeiro, com o posto sob o local.
    const protocols = screen.getAllByText(/^2026-0000/).map((el) => el.textContent);
    expect(protocols[0]).toBe('2026-000099');
    expect(screen.getAllByText('Secretaria: Obras').length).toBeGreaterThan(0);

    await user.selectOptions(select, obrasId);
    expect(
      await screen.findByText(metaText(/^Obras · 1 de 2 ocorrências das suas secretarias/)),
    ).toBeVisible();
    // Na versão curta do celular baixo, a secretaria escolhida segue junto das atrasadas.
    expect(screen.getByText(/^Obras · 1 atrasada, há/)).toHaveAttribute('aria-hidden', 'true');
  });
});
