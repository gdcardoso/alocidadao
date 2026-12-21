import type {
  OccurrenceWorkflow,
  PanelWorkflowReadOnly,
  WorkflowTransitionTrigger,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { Check, MapPin } from 'lucide-react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import styles from './WorkflowStepsDialog.module.css';
import { STEP_WHERE_LABELS } from '../format/step-where';

export interface WorkflowStepsDialogProps {
  workflow: OccurrenceWorkflow;
  onClose: () => void;
}

type Step = PanelWorkflowReadOnly['steps'][number];
type Transition = PanelWorkflowReadOnly['transitions'][number];

/** Quem move a ocorrência quando não é o gestor: dito na língua de quem lê o painel. */
const TRIGGER_NOTE: Record<Exclude<WorkflowTransitionTrigger, 'manual'>, string> = {
  field_complete: 'quando a equipe conclui',
  field_impediment: 'quando a equipe registra um impedimento',
  citizen_confirm: 'quando o cidadão confirma',
  citizen_contest: 'quando o cidadão contesta',
  auto_timeout: 'sozinha',
};

function plural(days: number): string {
  return days === 1 ? '1 dia' : `${days} dias`;
}

/** Onde a etapa acontece e quanto tempo tem: "Posto Obras · prazo de 7 dias". */
function stepMeta(step: Step, categoryStation: string | null): string {
  const where =
    step.stepType === 'citizen'
      ? STEP_WHERE_LABELS.citizen
      : step.useCategoryDepartment
        ? categoryStation
          ? `Posto ${categoryStation}`
          : 'Posto da categoria'
        : step.departmentName
          ? `Posto ${step.departmentName}`
          : null;
  const due = step.slaDays ? `prazo de ${plural(step.slaDays)}` : null;
  return [where, due].filter(Boolean).join(' · ');
}

function transitionNote(transition: Transition): string | null {
  if (transition.trigger === 'manual') return null;
  if (transition.trigger === 'auto_timeout' && transition.autoAfterDays)
    return `sozinha, depois de ${plural(transition.autoAfterDays)}`;
  return TRIGGER_NOTE[transition.trigger];
}

/**
 * O gestor decide: o nome da ação ("Recusar"). Sozinha: só quem move e quando ("quando a equipe
 * conclui", "sozinha, depois de 7 dias"), sem repetir o nome da regra.
 */
function exitLabel(transition: Transition, note: string | null): string {
  return note ?? transition.label;
}

/**
 * As etapas do fluxo em lista, na ordem configurada: por onde a ocorrência passou (✓), onde
 * está ("Você está aqui", com posto e prazo) e para onde pode ir daqui. Substitui o grafo do
 * editor, que no diálogo ficava com letra de 6 px e cortava a etapa atual; o grafo continua no
 * backoffice, onde o fluxo é desenhado. Os encerramentos (Concluída, Recusada…) vão numa linha
 * só no fim.
 */
export function WorkflowStepsDialog({ workflow, onClose }: WorkflowStepsDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['panel-workflow', tenantId, workflow.workflowId],
    queryFn: () => session.withAuth(() => api.panelWorkflow(tenantId, workflow.workflowId)),
  });

  const currentId = workflow.currentStep.id;
  // Por id e por nome: depois de migrar de versão, o histórico guarda ids da versão antiga.
  const visited = new Set<string>();
  for (const event of workflow.history) {
    for (const mark of [event.fromStepId, event.fromStepName, event.toStepId, event.toStepName])
      if (mark) visited.add(mark);
  }

  const steps = (query.data?.steps ?? []).toSorted((a, b) => a.sortOrder - b.sortOrder);
  const current = steps.find((step) => step.id === currentId);
  // "Posto da categoria" vira o nome do posto quando a etapa atual o resolve.
  const categoryStation = current?.useCategoryDepartment
    ? workflow.currentStep.departmentName
    : null;
  const path = steps.filter((step) => step.stepType !== 'final' || step.id === currentId);
  const endings = steps.filter((step) => step.stepType === 'final' && step.id !== currentId);
  const nameOf = new Map(steps.map((step) => [step.key, step.name]));
  const exits = (query.data?.transitions ?? []).filter((t) => t.fromStepId === currentId);

  return (
    <Dialog
      title={workflow.workflowName}
      subtitle="Etapas desta ocorrência e para onde ela pode ir"
      onClose={onClose}
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {query.isError ? (
        <p role="alert">Não foi possível carregar as etapas do fluxo. Feche e tente de novo.</p>
      ) : !query.data ? (
        <p>Carregando etapas…</p>
      ) : (
        <>
          <ol className={styles.steps} aria-label="Etapas do fluxo">
            {path.map((step) => {
              const isCurrent = step.id === currentId;
              const done = !isCurrent && (visited.has(step.id) || visited.has(step.name));
              const meta = stepMeta(step, categoryStation);
              return (
                <li
                  key={step.id}
                  className={`${styles.step} ${isCurrent ? styles.current : ''}`}
                  aria-current={isCurrent ? 'step' : undefined}
                >
                  <span
                    className={`${styles.marker} ${done ? styles.done : ''} ${isCurrent ? styles.here : ''}`}
                    aria-hidden="true"
                  >
                    {done ? <Check size={14} /> : isCurrent ? <MapPin size={14} /> : null}
                  </span>
                  <div className={styles.body}>
                    <div className={styles.nameRow}>
                      <span className={styles.name}>{step.name}</span>
                      {isCurrent ? <span className={styles.hereLabel}>Você está aqui</span> : null}
                      {done ? <span className={styles.srOnly}>(já passou)</span> : null}
                    </div>
                    {meta ? <p className={styles.meta}>{meta}</p> : null}
                    {isCurrent && exits.length > 0 ? (
                      <div className={styles.exits}>
                        <p className={styles.exitsTitle}>Daqui pode ir para</p>
                        <ul className={styles.exitList}>
                          {exits.map((exit) => {
                            const note = transitionNote(exit);
                            return (
                              <li key={exit.id}>
                                <strong>{nameOf.get(exit.toStepKey) ?? exit.toStepKey}</strong>{' '}
                                <span className={styles.exitHow}>({exitLabel(exit, note)})</span>
                              </li>
                            );
                          })}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
          {endings.length > 0 ? (
            <p className={styles.endings}>
              Termina em: {endings.map((step) => step.name).join(' · ')}
            </p>
          ) : null}
        </>
      )}
    </Dialog>
  );
}
