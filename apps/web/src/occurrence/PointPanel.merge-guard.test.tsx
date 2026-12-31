import type {
  AvailableWorkflowTransition,
  OccurrenceDetail,
  OccurrenceWorkflow,
  PanelContext,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { PointPanel } from './PointPanel';

// Gaveta da triagem com o fluxo carregado e relato parecido (#50).
vi.mock('../api', () => ({
  api: {
    panelOccurrence: vi.fn(),
    panelOccurrenceWorkflow: vi.fn(),
    panelDismissSuggestion: vi.fn(),
  },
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

const OTHER_A = '22222222-2222-4222-8222-222222222222';
const OTHER_B = '55555555-5555-4555-8555-555555555555';

function suggestion(otherId: string, protocol: string, distanceM: number) {
  return {
    occurrenceId: otherId,
    protocol,
    categoryName: 'Buraco na via',
    description: null,
    distanceM,
    requestCount: 1,
    hasActiveWorkOrder: false,
    suggestedStays: false,
  };
}

function detail(overrides: Partial<OccurrenceDetail> = {}): OccurrenceDetail {
  return {
    publication: null,
    id: occurrenceId,
    status: 'triage',
    statusSince: new Date(Date.now() - day).toISOString(),
    category: {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 30,
      defaultDeadlineDays: 5,
      departmentId: '44444444-4444-4444-8444-444444444444',
      departmentName: 'Obras',
    },
    address: 'Rua 1137, 85',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 2,
    requests: ['aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa', 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa'].map(
      (id, index) => ({
        id,
        protocol: `2026-00003${index + 8}`,
        description: index === 0 ? 'lixo na calçada grande' : null,
        createdAt: '2026-12-30T20:04:00.000Z',
        distanceM: index * 3,
        photoUrl: null,
        problem: null,
        answers: [],
        anonymous: false,
        hasRisk: false,
      }),
    ),
    cancelledRequests: [],
    suggestions: [suggestion(OTHER_A, '2026-000037', 5)],
    activeWorkOrder: null,
    fieldReports: [],
    ...overrides,
  };
}

function transition(
  key: string,
  label: string,
  toStepType: 'field' | 'review' | 'final',
  toPublicStatus: AvailableWorkflowTransition['toPublicStatus'],
): AvailableWorkflowTransition {
  return {
    id: crypto.randomUUID(),
    key,
    label,
    toStepId: crypto.randomUUID(),
    toStepKey: key,
    toStepName: label,
    toStepType,
    toPublicStatus,
    toStepSlaDays: null,
    toDepartmentId: null,
    toDepartmentName: null,
    requirements: { comment: false, reason: false, photo: false, team: false, dueDate: false },
    visibleToCitizen: true,
  };
}

function workflow(): OccurrenceWorkflow {
  return {
    instanceId: '66666666-6666-4666-8666-666666666666',
    workflowId: '77777777-7777-4777-8777-777777777777',
    workflowName: 'Fluxo padrão',
    versionId: '88888888-8888-4888-8888-888888888888',
    versionNumber: 1,
    currentStep: {
      id: '99999999-9999-4999-8999-999999999999',
      key: 'triagem',
      name: 'Triagem',
      stepType: 'review',
      publicStatus: 'open',
      departmentId: '44444444-4444-4444-8444-444444444444',
      departmentName: 'Obras',
      slaDays: 2,
      visibleToCitizen: true,
    },
    stepDueAt: null,
    enteredAt: new Date(Date.now() - day).toISOString(),
    closedAt: null,
    // Como a API devolve na triagem: "atribuir" é transição; needsFieldAssignment só na etapa de campo.
    needsFieldAssignment: false,
    availableTransitions: [
      transition('atribuir', 'Atribuir a uma equipe', 'field', 'in_progress'),
      transition(
        'pendente_concessionaria',
        'Pendente da concessionária',
        'review',
        'pending_utility',
      ),
      transition('recusar', 'Recusar', 'final', 'rejected'),
    ],
    history: [],
  };
}

function renderPanel() {
  const user = userEvent.setup();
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
  return user;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(api.panelOccurrenceWorkflow).mockResolvedValue(workflow());
});

const isBlocked = (element: HTMLElement) => element.getAttribute('aria-disabled') === 'true';

describe('bloqueio por relato parecido sem decisão (#50)', () => {
  it('atribuir e concessionária ficam bloqueados, no Tab, com o motivo logo abaixo; recusar segue livre', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(detail());
    const user = renderPanel();
    // Espera o fluxo: antes dele, o rodapé é o da triagem sem transições.
    const utility = await screen.findByRole('button', { name: 'Pendente da concessionária' });
    const assign = screen.getByRole('button', { name: 'Atribuir a uma equipe' });
    expect(isBlocked(assign)).toBe(true);
    expect(assign).toBeEnabled(); // aria-disabled: segue alcançável pelo teclado
    expect(isBlocked(utility)).toBe(true);
    const refuse = screen.getByRole('button', { name: 'Recusar' });
    expect(isBlocked(refuse)).toBe(false);
    expect(refuse).toBeEnabled();

    const hint = screen.getByRole('button', {
      name: 'Decida sobre o relato parecido para atribuir',
    });
    expect(assign.getAttribute('aria-describedby')).toBe(hint.id);
    // A dica vem logo abaixo do botão principal, antes da linha Concessionária/Recusar.
    expect(assign.compareDocumentPosition(hint) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(hint.compareDocumentPosition(utility) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();

    // Clicar no bloqueado não abre nada.
    await user.click(assign);
    await user.click(utility);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // A dica leva o foco ao bloco amarelo.
    await user.click(hint);
    expect(screen.getByRole('region', { name: '1 relato parecido a 5 m' })).toHaveFocus();
  });

  it('relato desmarcado e relato parecido: as duas dicas, as duas na descrição (RF-06)', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(detail());
    const user = renderPanel();
    await screen.findByRole('button', { name: 'Pendente da concessionária' });
    await user.click(screen.getByRole('checkbox', { name: 'Relato 2026-000039' }));
    const unchecked = screen.getByText('Separe os relatos desmarcados antes de atribuir.');
    const hint = screen.getByRole('button', {
      name: 'Decida sobre o relato parecido para atribuir',
    });
    const assign = screen.getByRole('button', { name: 'Atribuir a uma equipe' });
    expect(assign.getAttribute('aria-describedby')?.split(' ')).toEqual([unchecked.id, hint.id]);
  });

  it('com mais de uma sugestão, a dica vai no plural', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(
      detail({
        suggestions: [
          suggestion(OTHER_A, '2026-000037', 5),
          suggestion(OTHER_B, '2026-000036', 12),
        ],
      }),
    );
    renderPanel();
    expect(
      await screen.findByRole('button', {
        name: 'Decida sobre os relatos parecidos para atribuir',
      }),
    ).toBeInTheDocument();
  });

  it('durante o Desfazer da junção, segue bloqueado com "Juntando em instantes"', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(detail());
    const user = renderPanel();
    await screen.findByRole('button', { name: 'Pendente da concessionária' });
    await user.click(
      screen.getByRole('button', { name: 'Trazer os relatos da 2026-000037 para cá' }),
    );
    expect(
      await screen.findByRole('button', { name: 'Juntando em instantes' }),
    ).toBeInTheDocument();
  });

  it('"É outro problema" libera a atribuição e anuncia', async () => {
    vi.mocked(api.panelDismissSuggestion).mockResolvedValue(undefined);
    vi.mocked(api.panelOccurrence)
      .mockResolvedValueOnce(detail())
      .mockResolvedValue(detail({ suggestions: [] }));
    const user = renderPanel();
    await screen.findByRole('button', { name: 'Pendente da concessionária' });
    expect(isBlocked(screen.getByRole('button', { name: 'Atribuir a uma equipe' }))).toBe(true);
    await user.click(screen.getByRole('button', { name: 'É outro problema' }));
    await waitFor(() =>
      expect(isBlocked(screen.getByRole('button', { name: 'Atribuir a uma equipe' }))).toBe(false),
    );
    expect(screen.getByText('Atribuição liberada')).toHaveAttribute('aria-live', 'polite');
    expect(isBlocked(screen.getByRole('button', { name: 'Pendente da concessionária' }))).toBe(
      false,
    );
  });

  it('abrir já sem sugestão não anuncia nada nem bloqueia', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(detail({ suggestions: [] }));
    renderPanel();
    await screen.findByRole('button', { name: 'Pendente da concessionária' });
    expect(isBlocked(screen.getByRole('button', { name: 'Atribuir a uma equipe' }))).toBe(false);
    expect(screen.queryByText('Atribuição liberada')).not.toBeInTheDocument();
    expect(screen.queryByText(/Decida sobre/)).not.toBeInTheDocument();
  });

  it('com a equipe já em campo, um relato parecido novo não bloqueia nada', async () => {
    vi.mocked(api.panelOccurrence).mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
          status: 'assigned',
          teamId: 'ccccccc1-cccc-4ccc-8ccc-cccccccccccc',
          teamName: 'Equipe Centro',
          dueAt: null,
          statusSince: new Date(Date.now() - day).toISOString(),
          impedimentReason: null,
          managerInstructions: null,
          route: null,
        } as OccurrenceDetail['activeWorkOrder'],
      }),
    );
    renderPanel();
    expect(await screen.findByText('1 relato parecido a 5 m')).toBeInTheDocument();
    expect(screen.queryByText(/Decida sobre/)).not.toBeInTheDocument();
  });
});
