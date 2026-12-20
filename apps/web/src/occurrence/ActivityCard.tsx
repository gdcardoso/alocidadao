import {
  deadlineTag,
  REWORK_REASON_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type OccurrenceDetail,
} from '@alocidadao/shared';
import { formatDayMonth } from '../format/date';
import { formatElapsed } from '../format/elapsed';
import { Badge } from '../ui/Badge';
import { lateBand } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import { workOrderTone } from '../ui/status-tone';
import styles from './ActivityCard.module.css';
import wfStyles from './WorkflowSection.module.css';

type ActiveWorkOrder = NonNullable<OccurrenceDetail['activeWorkOrder']>;

/** Quem disse o quê, na situação atual: o pedido de ajuste do gestor ou a nota do agente. */
function noteTitle(workOrder: ActiveWorkOrder, now: Date): string {
  const note = workOrder.statusNote!;
  const when = formatElapsed(new Date(note.at), now);
  if (workOrder.status === 'rework_requested') {
    return note.authorName
      ? `Ajuste pedido por ${note.authorName}, ${when}`
      : `Ajuste pedido ${when}`;
  }
  return note.authorName ? `Nota de ${note.authorName}, ${when}` : `Nota do agente, ${when}`;
}

/**
 * A atividade da equipe, na gaveta: com quem está, em que situação, o prazo combinado, o que o
 * gestor pediu ao atribuir e, em "Ajuste pedido" ou "Impedida", o que foi dito. Antes de
 * reatribuir ou mudar o prazo, a pessoa vê o que está acontecendo sem sair da gaveta.
 */
export function ActivityCard({ workOrder, now }: { workOrder: ActiveWorkOrder; now: Date }) {
  const note = workOrder.statusNote;
  return (
    <section className={wfStyles.box} aria-label="Atividade da equipe">
      <div className={wfStyles.top}>
        <div>
          <div className={wfStyles.wfName}>Atividade</div>
          <div className={wfStyles.stepTitle}>{workOrder.teamName}</div>
        </div>
        <Badge tone={workOrderTone(workOrder.status)}>
          {WORK_ORDER_STATUS_LABELS[workOrder.status]}
        </Badge>
      </div>
      <p className={styles.due}>
        <span className={styles.label}>Prazo combinado</span>
        {workOrder.dueAt ? (
          <span className={styles.dueValue}>
            {formatDayMonth(new Date(workOrder.dueAt))}
            <LateText band={lateBand(new Date(workOrder.dueAt), now)}>
              {deadlineTag(workOrder.dueAt, now)}
            </LateText>
          </span>
        ) : (
          <span>Sem prazo</span>
        )}
      </p>
      {note ? (
        <div className={styles.note}>
          <p className={styles.label}>{noteTitle(workOrder, now)}</p>
          {note.reasons.length > 0 ? (
            <ul className={styles.reasons}>
              {note.reasons.map((reason) => (
                <li key={reason}>{REWORK_REASON_LABELS[reason]}</li>
              ))}
            </ul>
          ) : null}
          {note.text ? <p className={styles.text}>{note.text}</p> : null}
        </div>
      ) : null}
      {workOrder.managerInstructions ? (
        <div className={styles.block}>
          <p className={styles.label}>Instruções para o agente</p>
          <p className={styles.text}>{workOrder.managerInstructions}</p>
        </div>
      ) : null}
    </section>
  );
}
