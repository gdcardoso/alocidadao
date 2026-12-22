import type {
  OccurrenceWorkflow,
  PanelWorkflowReadOnly,
  WorkflowTransitionTrigger,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { useEffect, useRef } from 'react';
import { ArrowRight, Check, MapPin } from 'lucide-react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { formatDayMonth } from '../format/date';
import { Dialog } from '../ui/Dialog';
import type { LateBand } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import styles from './WorkflowStepsDialog.module.css';
import { STEP_WHERE_LABELS } from '../format/step-where';

export interface WorkflowStepsDialogProps {
  workflow: OccurrenceWorkflow;
  /** Qual ocorrência: "Buraco na via · Av. Anhanguera, 88". */
  occurrenceLabel: string;
  /** Situação do prazo da etapa atual, no texto da gaveta ("Atrasada há 46 dias"). */
  currentDeadline: string | null;
  /** Faixa do prazo da etapa atual: atrasada leva o relógio âmbar, como na fila e na gaveta. */
  currentLate: LateBand;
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

/**
 * Onde a etapa acontece e quanto tempo tem: "Posto Obras · prazo de 7 dias". Na etapa atual,
 * desde quando ("Posto Obras · desde 2 nov"); a situação do prazo vem ao lado, com o relógio
 * (lado a lado com a gaveta, "prazo de 7 dias" parecia contradizer o atraso).
 */
function stepMeta(step: Step, categoryStation: string | null, since: string | null = null): string {
  const where =
    step.stepType === 'citizen'
      ? STEP_WHERE_LABELS.citizen
      : step.useCategoryDepartment
        ? categoryStation
          ? `Secretaria: ${categoryStation}`
          : 'Secretaria da categoria'
        : step.departmentName
          ? `Secretaria: ${step.departmentName}`
          : null;
  if (since) return [where, `desde ${since}`].filter(Boolean).join(' · ');
  const due = step.slaDays ? `prazo de ${plural(step.slaDays)}` : null;
  return [where, due].filter(Boolean).join(' · ');
}

/**
 * O nome que o gestor vê no botão, por chave da transição: a lista não pode falar "Pedir
 * ajuste" quando a Revisão diz "Devolver ao agente". Sem correspondência, o nome configurado.
 */
const BUTTON_LABELS: Record<string, string> = {
  atribuir: 'Atribuir a uma equipe',
  recusar: 'Recusar',
  pedir_ajuste: 'Devolver ao agente',
  publicar: 'Publicar para os cidadãos',
  reagendar: 'Reagendar com a mesma equipe',
  reatribuir: 'Reatribuir a outra equipe',
  devolver_triagem: 'Devolver para triagem',
};

/** Quem move uma transição manual que o gestor não aciona. */
const ACTOR_NOTE: Partial<Record<Transition['allowedActors'][number], string>> = {
  citizen: 'pelo cidadão',
  field_agent: 'pela equipe',
  system: 'sozinha',
};
const KEY_NOTE: Record<string, string> = { cancelar: 'se o cidadão cancelar' };

/**
 * Como a saída acontece: `action` quando é o gestor quem decide (o nome do botão), `note`
 * quando outra pessoa ou o sistema move ("quando a equipe conclui", "se o cidadão cancelar").
 */
function exitHow(transition: Transition): { action: string } | { note: string } {
  if (transition.trigger === 'auto_timeout')
    return {
      note: transition.autoAfterDays
        ? `sozinha, depois de ${plural(transition.autoAfterDays)}`
        : 'sozinha',
    };
  if (transition.trigger !== 'manual') return { note: TRIGGER_NOTE[transition.trigger] };
  const managerActs = transition.allowedActors.some(
    (actor) => actor === 'manager' || actor === 'tenant_admin',
  );
  if (managerActs) return { action: BUTTON_LABELS[transition.key] ?? transition.label };
  const actor = transition.allowedActors.find((item) => ACTOR_NOTE[item]);
  return {
    note: KEY_NOTE[transition.key] ?? (actor ? ACTOR_NOTE[actor]! : transition.label),
  };
}

/** Transições que tiram a ocorrência do caminho: exceção, não passo. */
const DETOUR_TRIGGERS = new Set<WorkflowTransitionTrigger>(['field_impediment', 'citizen_contest']);

/** Condição do desvio, dita pelo que leva até ele. */
function detourCondition(entries: Transition[]): string {
  const entry = entries[0];
  if (!entry) return 'Só em casos especiais';
  if (entry.trigger === 'field_impediment') return 'Só se a equipe registrar um impedimento';
  if (entry.trigger === 'citizen_contest') return 'Só se o cidadão contestar';
  const how = exitHow(entry);
  return 'action' in how ? `Só se você escolher "${how.action}"` : `Só ${how.note}`;
}

/**
 * O desvio em que a ocorrência está já aconteceu: o fato, não a hipótese ("A equipe registrou
 * um impedimento", não "Só se a equipe registrar…").
 */
function detourFact(entries: Transition[]): string {
  const entry = entries[0];
  if (entry?.trigger === 'field_impediment') return 'A equipe registrou um impedimento';
  if (entry?.trigger === 'citizen_contest') return 'O cidadão contestou o serviço';
  return 'A ocorrência saiu do caminho';
}

/**
 * O caminho principal: do início, seguindo as transições para a frente (ordem maior), sem as
 * de exceção (impedimento, contestação) e sem os encerramentos. O resto das etapas não finais
 * são desvios, cada um com a condição que leva a ele; desenhá-los no caminho fazia parecer que
 * toda ocorrência passa por Impedimento.
 */
function splitPath(steps: Step[], transitions: Transition[]) {
  const byId = new Map(steps.map((step) => [step.id, step]));
  const initial = steps.find((step) => step.isInitial) ?? steps[0];
  const onPath = new Set<string>(initial ? [initial.id] : []);
  const queue = initial ? [initial] : [];
  while (queue.length > 0) {
    const from = queue.shift()!;
    for (const t of transitions) {
      if (t.fromStepId !== from.id || DETOUR_TRIGGERS.has(t.trigger)) continue;
      const to = byId.get(t.toStepId);
      if (!to || to.stepType === 'final' || onPath.has(to.id) || to.sortOrder <= from.sortOrder)
        continue;
      onPath.add(to.id);
      queue.push(to);
    }
  }
  const main = steps.filter((step) => onPath.has(step.id));
  const detours = steps
    .filter((step) => step.stepType !== 'final' && !onPath.has(step.id))
    .map((step) => {
      const entries = transitions.filter((t) => t.toStepId === step.id);
      return { step, condition: detourCondition(entries), fact: detourFact(entries) };
    });
  return { main, detours };
}

/**
 * As etapas do fluxo em lista, na ordem configurada: por onde a ocorrência passou (✓), onde
 * está ("Você está aqui", com posto e prazo) e para onde pode ir daqui. Substitui o grafo do
 * editor, que no diálogo ficava com letra de 6 px e cortava a etapa atual; o grafo continua no
 * backoffice, onde o fluxo é desenhado. Os encerramentos (Concluída, Recusada…) vão numa linha
 * só no fim.
 */
export function WorkflowStepsDialog({
  workflow,
  occurrenceLabel,
  currentDeadline,
  currentLate,
  onClose,
}: WorkflowStepsDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const query = useQuery({
    queryKey: ['panel-workflow', tenantId, workflow.workflowId],
    queryFn: () => session.withAuth(() => api.panelWorkflow(tenantId, workflow.workflowId)),
  });

  const currentId = workflow.currentStep.id;
  // Ao abrir, a etapa atual entra inteira na área visível: um desvio fica no fim da lista e,
  // em tela baixa, caía atrás do rodapé.
  const currentRef = useRef<HTMLLIElement>(null);
  const loaded = Boolean(query.data);
  useEffect(() => {
    if (loaded) currentRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [loaded]);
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
  const transitions = query.data?.transitions ?? [];
  const { main, detours } = splitPath(steps, transitions);
  const endings = steps.filter((step) => step.stepType === 'final' && step.id !== currentId);
  const nameOf = new Map(steps.map((step) => [step.key, step.name]));
  const exits = transitions.filter((t) => t.fromStepId === currentId);
  // Num desvio, "Desvios possíveis" com "Você está aqui" dentro soava como hipótese.
  const inDetour = detours.some(({ step }) => step.id === currentId);

  /** `condition`: o que leva ao desvio; na etapa atual, `fact` (o que levou). */
  function renderStep(step: Step, condition: string | null, fact: string | null = null) {
    const isCurrent = step.id === currentId;
    const done = !isCurrent && (visited.has(step.id) || visited.has(step.name));
    const meta = stepMeta(
      step,
      categoryStation,
      isCurrent ? formatDayMonth(new Date(workflow.enteredAt)) : null,
    );
    const deadline = isCurrent ? currentDeadline : null;
    return (
      <li
        key={step.id}
        className={`${styles.step} ${isCurrent ? styles.current : ''}`}
        aria-current={isCurrent ? 'step' : undefined}
        ref={isCurrent ? currentRef : undefined}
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
          {condition ? (
            <p className={styles.condition}>{isCurrent && fact ? fact : condition}</p>
          ) : null}
          {meta || deadline ? (
            <p className={styles.meta}>
              {meta}
              {meta && deadline ? ' · ' : null}
              {deadline ? <LateText band={currentLate}>{deadline}</LateText> : null}
            </p>
          ) : null}
          {isCurrent && exits.length > 0 ? (
            <div className={styles.exits}>
              <p className={styles.exitsTitle}>Daqui pode ir para</p>
              <ul className={styles.exitList}>
                {exits.map((exit) => {
                  const how = exitHow(exit);
                  const target = nameOf.get(exit.toStepKey) ?? exit.toStepKey;
                  // A ação vem antes do destino ("Recusar → Recusada"); sem ação do gestor, o
                  // destino e quem move ("Revisão, quando a equipe conclui").
                  return (
                    <li key={exit.id}>
                      {'action' in how ? (
                        <>
                          <strong>{how.action}</strong>
                          <span className={styles.exitHow}>
                            {' '}
                            <ArrowRight size={14} className={styles.arrow} aria-hidden="true" />
                            <span className={styles.srOnly}>leva para</span> {target}
                          </span>
                        </>
                      ) : (
                        <>
                          <strong>{target}</strong>
                          <span className={styles.exitHow}>, {how.note}</span>
                        </>
                      )}
                    </li>
                  );
                })}
              </ul>
            </div>
          ) : null}
        </div>
      </li>
    );
  }

  return (
    <Dialog
      title="Etapas do fluxo"
      subtitle={`${workflow.workflowName} · ${occurrenceLabel}`}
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
          <ol className={styles.steps} aria-label="Caminho da ocorrência">
            {main.map((step) => renderStep(step, null))}
          </ol>
          {detours.length > 0 ? (
            <section className={styles.detours} aria-labelledby="detours-title">
              <h3 id="detours-title" className={styles.detoursTitle}>
                {inDetour ? 'Fora do caminho' : 'Desvios possíveis'}
              </h3>
              <ul className={`${styles.steps} ${styles.detourList}`}>
                {detours.map(({ step, condition, fact }) => renderStep(step, condition, fact))}
              </ul>
            </section>
          ) : null}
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
