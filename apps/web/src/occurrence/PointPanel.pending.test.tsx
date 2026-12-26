import type { OccurrenceDetail, OccurrenceWorkflow, PanelContext } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { PointPanel } from './PointPanel';

// Gaveta com o fluxo carregado (a do PointPanel.test não simula a rota do workflow).
vi.mock('../api', () => ({
  api: { panelOccurrence: vi.fn(), panelOccurrenceWorkflow: vi.fn() },
}));

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const occurrenceId = '11111111-1111-4111-8111-111111111111';
const day = 86_400_000;

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

function detail(status: OccurrenceDetail['status']): OccurrenceDetail {
  return {
    publication: null,
    id: occurrenceId,
    status,
    statusSince: new Date(Date.now() - 20 * day).toISOString(),
    category: {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 30,
      defaultDeadlineDays: 5,
      departmentId: '44444444-4444-4444-8444-444444444444',
      departmentName: 'Obras',
      hasQuestions: false,
    },
    address: 'Rua 1137, 85',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 1,
    requests: [],
    cancelledRequests: [],
    suggestions: [],
    activeWorkOrder: null,
    fieldReports: [],
  };
}

function workflow(enteredDaysAgo: number): OccurrenceWorkflow {
  return {
    instanceId: '66666666-6666-4666-8666-666666666666',
    workflowId: '77777777-7777-4777-8777-777777777777',
    workflowName: 'Fluxo padrão',
    versionId: '88888888-8888-4888-8888-888888888888',
    versionNumber: 1,
    currentStep: {
      id: '99999999-9999-4999-8999-999999999999',
      key: 'pendente_concessionaria',
      name: 'Pendente (concessionária)',
      stepType: 'review',
      publicStatus: 'pending_utility',
      departmentId: '44444444-4444-4444-8444-444444444444',
      departmentName: 'Obras',
      slaDays: null,
      visibleToCitizen: false,
    },
    stepDueAt: null,
    enteredAt: new Date(Date.now() - enteredDaysAgo * day - 60_000).toISOString(),
    closedAt: null,
    needsFieldAssignment: false,
    availableTransitions: [],
    history: [],
  };
}

function renderPanel() {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  render(
    <QueryClientProvider
      client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}
    >
      <SessionProvider session={session}>
        <PanelValueContext.Provider value={{ tenantId, context, counts: undefined, support: null }}>
          <MemoryRouter>
            <ToastProvider>
              <PointPanel
                occurrenceId={occurrenceId}
                onClose={vi.fn()}
                onAssign={vi.fn()}
                onChanged={vi.fn()}
              />
            </ToastProvider>
          </MemoryRouter>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.panelOccurrenceWorkflow).mockResolvedValue(workflow(16));
});

describe('gaveta da ocorrência pendente da concessionária (#14)', () => {
  it('mostra o selo e há quanto tempo está pendente, sem prazo', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(detail('pending_utility'));
    renderPanel();
    expect(await screen.findAllByText('Pendente (concessionária)')).not.toHaveLength(0);
    expect(await screen.findByText(/^Pendente há\s16\sdias$/)).toBeInTheDocument();
    expect(screen.queryByText(/^(Vence|Atrasada)/)).not.toBeInTheDocument();
  });

  it('fora da pendência não mostra o tempo pendente', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(detail('triage'));
    renderPanel();
    expect(await screen.findByText('Na triagem')).toBeInTheDocument();
    expect(screen.queryByText(/^Pendente há/)).not.toBeInTheDocument();
  });
});
