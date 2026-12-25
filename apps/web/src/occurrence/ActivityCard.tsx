import {
  IMPEDIMENT_REASON_LABELS,
  REWORK_REASON_LABELS,
  WORK_ORDER_STATUS_LABELS,
  type OccurrenceDetail,
} from '@alocidadao/shared';
import { Link } from 'react-router';
import { formatDayMonth } from '../format/date';
import { formatElapsed } from '../format/elapsed';
import { Badge } from '../ui/Badge';
import { OfflineSeal } from '../ui/OfflineSeal';
import { expiredText } from '../ui/late-band';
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
  // Impedida: o motivo vem junto da nota (antes só aparecia no rodapé, longe do texto).
  const reason = workOrder.impedimentReason
    ? IMPEDIMENT_REASON_LABELS[workOrder.impedimentReason]
    : 'motivo não informado';
  return `Impedimento: ${reason} · ${note.authorName ?? 'agente'}, ${when}`;
}

/**
 * A atividade da equipe, na gaveta: com quem está, em que situação, o prazo combinado, o que o
 * gestor pediu ao atribuir e, em "Ajuste pedido" ou "Impedida", o que foi dito. Antes de
 * reatribuir ou mudar o prazo, a pessoa vê o que está acontecendo sem sair da gaveta.
 */
export function ActivityCard({ workOrder, now }: { workOrder: ActiveWorkOrder; now: Date }) {
  const note = workOrder.statusNote;
  const expired = workOrder.status === 'impeded' ? null : expiredText(workOrder.dueAt, now);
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
      {/* A data e, vencida, há quanto tempo: o cabeçalho da gaveta mostra o prazo da etapa, que
          pode não ser o combinado com a equipe. Impedida, a data é a que a equipe tinha (o prazo
          que conta agora é o da decisão) e não ganha o "venceu". */}
      <p className={styles.due}>
        <span className={styles.label}>
          {workOrder.status === 'impeded' ? 'Prazo combinado com a equipe era' : 'Prazo combinado'}
        </span>
        <span>
          {workOrder.dueAt ? formatDayMonth(new Date(workOrder.dueAt)) : 'Sem prazo'}
          {expired ? <span className={styles.expired}> · {expired}</span> : null}
        </span>
      </p>
      {/* Parada de roteiro (#13): quem reatribui ou muda o prazo daqui sabe que mexe numa parada,
          e chega ao roteiro com um toque. O número é o mesmo do detalhe do roteiro. */}
      {workOrder.route ? (
        <p className={styles.due}>
          <span className={styles.label}>Roteiro</span>
          <span>
            Parada {workOrder.route.stopNumber} de {workOrder.route.stopCount} ·{' '}
            <Link className={styles.routeLink} to={`/roteiros/${workOrder.route.id}`}>
              {workOrder.route.name}
            </Link>
          </span>
        </p>
      ) : null}
      {/* A ação que levou ao status atual foi feita sem internet e chegou depois (#22). */}
      {workOrder.offline ? (
        <p className={styles.offline}>
          <OfflineSeal offline={workOrder.offline} />
        </p>
      ) : null}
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
