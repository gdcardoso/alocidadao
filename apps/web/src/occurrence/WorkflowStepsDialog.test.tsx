import type { OccurrenceWorkflow, PanelContext, PanelWorkflowReadOnly } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { WorkflowStepsDialog } from './WorkflowStepsDialog';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({ api: { panelWorkflow: vi.fn() } }));

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const context = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos' },
  role: 'manager',
} as unknown as PanelContext;

const id = (n: number) => `0000000${n}-0000-4000-8000-000000000000`;
function step(n: number, key: string, name: string, stepType: string, extra = {}) {
  return {
    id: id(n),
    key,
    name,
    stepType,
    departmentId: null,
    departmentName: null,
    useCategoryDepartment: true,
    publicStatus: 'in_progress',
    slaDays: null,
    isInitial: n === 1,
    visibleToCitizen: true,
    position: { x: 0, y: 0 },
    sortOrder: n,
    ...extra,
  };
}
const STEP_NUMBER: Record<string, number> = {
  triagem: 1,
  execucao: 2,
  revisao: 3,
  confirmacao: 4,
  concluida: 5,
  recusada: 6,
  impedimento: 7,
};

function transition(
  n: number,
  label: string,
  from: number,
  to: string,
  trigger = 'manual',
  key = `t${n}`,
  allowedActors = ['manager'],
) {
  return {
    id: id(n),
    key,
    label,
    fromStepId: id(from),
    fromStepKey: 'x',
    toStepId: id(STEP_NUMBER[to] ?? 9),
    toStepKey: to,
    trigger,
    allowedActors,
    requirements: {},
    visibleToCitizen: false,
    autoAfterDays: null,
    sortOrder: n,
  };
}

const data = {
  workflowId: id(8),
  workflowName: 'Fluxo padrão',
  versionId: id(8),
  versionNumber: 1,
  steps: [
    step(1, 'triagem', 'Triagem', 'review', { slaDays: 2 }),
    step(2, 'execucao', 'Execução', 'field', { slaDays: 7 }),
    step(3, 'revisao', 'Revisão', 'review'),
    step(4, 'confirmacao', 'Confirmação', 'citizen', { slaDays: 7 }),
    step(5, 'concluida', 'Concluída', 'final'),
    step(6, 'recusada', 'Recusada', 'final'),
    step(7, 'impedimento', 'Impedimento', 'review', { slaDays: 2 }),
  ],
  transitions: [
    transition(1, 'Concluir atividade', 2, 'revisao', 'field_complete', 'concluir', ['system']),
    transition(2, 'Recusar', 2, 'recusada', 'manual', 'recusar'),
    transition(4, 'Pedir ajuste', 2, 'execucao', 'manual', 'pedir_ajuste'),
    transition(5, 'Cancelar solicitação', 2, 'cancelada', 'manual', 'cancelar', ['citizen']),
    transition(3, 'Atribuir a uma equipe', 1, 'execucao'),
    transition(6, 'Publicar para o cidadão', 3, 'confirmacao', 'manual', 'publicar'),
    transition(7, 'Registrar impedimento', 2, 'impedimento', 'field_impediment', 'imp', ['system']),
  ],
} as unknown as PanelWorkflowReadOnly;

const workflow = {
  workflowId: id(8),
  workflowName: 'Fluxo padrão',
  currentStep: { id: id(2), name: 'Execução', departmentName: 'Obras' },
  enteredAt: '2026-11-02T12:00:00.000Z',
  history: [
    { fromStepId: id(1), fromStepName: 'Triagem', toStepId: id(2), toStepName: 'Execução' },
  ],
} as unknown as OccurrenceWorkflow;

function renderDialog(current: OccurrenceWorkflow = workflow) {
  vi.mocked(api.panelWorkflow).mockResolvedValue(data);
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  render(
    <QueryClientProvider client={new QueryClient()}>
      <SessionProvider session={session}>
        <PanelValueContext.Provider value={{ tenantId, context, counts: undefined, support: null }}>
          <WorkflowStepsDialog
            workflow={current}
            occurrenceLabel="Buraco na via · Av. Anhanguera, 88"
            currentDeadline="Atrasada há 46 dias"
            currentLate="late"
            onClose={vi.fn()}
          />
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

describe('WorkflowStepsDialog', () => {
  it('lists the steps in order, marks where the occurrence is and where it can go', async () => {
    renderDialog();
    const list = await screen.findByRole('list', { name: 'Caminho da ocorrência' });
    const items = within(list)
      .getAllByRole('listitem')
      .filter((li) => li.parentElement === list);
    expect(items.map((li) => li.querySelector('span')?.nextElementSibling?.textContent)).toEqual([
      expect.stringContaining('Triagem'),
      expect.stringContaining('Execução'),
      expect.stringContaining('Revisão'),
      expect.stringContaining('Confirmação'),
    ]);
    // A etapa atual: "Você está aqui", o posto da categoria resolvido e o prazo.
    const current = items[1]!;
    expect(current).toHaveAttribute('aria-current', 'step');
    expect(within(current).getByText('Você está aqui')).toBeInTheDocument();
    // Na etapa atual, a situação real no lugar do prazo configurado, com o relógio da fila.
    const meta = within(current).getByText(metaText(/^Secretaria: Obras · desde 2 nov/));
    expect(meta).toHaveTextContent(
      'Secretaria: Obras · desde 2 nov · Atrasada há 46 dias (atrasada)',
    );
    expect(meta.querySelector('[data-late="true"]')).not.toBeNull();
    // O título diz o que é e o subtítulo, de qual fluxo e ocorrência.
    expect(screen.getByRole('dialog', { name: 'Etapas do fluxo' })).toBeInTheDocument();
    expect(
      screen.getByText(metaText('Fluxo padrão · Buraco na via · Av. Anhanguera, 88')),
    ).toBeInTheDocument();
    // As saídas: a do gestor pelo nome do botão, antes do destino; as outras por quem move.
    const exits = within(current)
      .getAllByRole('listitem')
      .map((li) => li.textContent);
    expect(exits).toEqual([
      'Revisão, quando a equipe conclui',
      'Recusar leva para Recusada',
      'Devolver ao agente leva para Execução',
      'cancelada, se o cidadão cancelar',
      'Impedimento, quando a equipe registra um impedimento',
    ]);
    expect(within(current).queryByText(/Pedir ajuste|solicitação/)).not.toBeInTheDocument();
    // Por onde já passou, para o leitor de tela também.
    expect(within(items[0]!).getByText('(já passou)')).toBeInTheDocument();
    expect(
      within(items[3]!).getByText(metaText('Com o cidadão · prazo de 7 dias')),
    ).toBeInTheDocument();
    // Impedimento é desvio, não passo: fora do caminho, com a condição.
    const detours = screen.getByRole('region', { name: 'Desvios possíveis' });
    // (o caminho tem só as 4 etapas conferidas acima; Impedimento aparece só como saída)
    expect(within(detours).getByText('Impedimento')).toBeInTheDocument();
    expect(
      within(detours).getByText('Só se a equipe registrar um impedimento'),
    ).toBeInTheDocument();
    // Os encerramentos numa linha só.
    expect(screen.getByText(metaText('Termina em: Concluída · Recusada'))).toBeInTheDocument();
  });

  it('in a detour, says what happened instead of the condition', async () => {
    renderDialog({
      ...workflow,
      currentStep: { ...workflow.currentStep, id: id(7), name: 'Impedimento' },
    } as OccurrenceWorkflow);
    const detours = await screen.findByRole('region', { name: 'Fora do caminho' });
    const current = within(detours)
      .getAllByRole('listitem')
      .find((li) => li.getAttribute('aria-current') === 'step')!;
    expect(within(current).getByText('A equipe registrou um impedimento')).toBeInTheDocument();
    expect(screen.queryByText(/Só se a equipe registrar/)).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Desvios possíveis' })).not.toBeInTheDocument();
  });
});
