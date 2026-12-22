import type { OccurrenceStepEventRow } from '@alocidadao/shared';
import { formatDayMonth } from '../format/date';
import styles from './WorkflowSection.module.css';

function eventHeadline(event: OccurrenceStepEventRow): string {
  switch (event.eventKind) {
    case 'enter':
      return `Iniciada em ${event.toStepName ?? 'etapa inicial'}`;
    case 'reclassify':
      return `Reclassificada → ${event.toStepName ?? 'nova etapa'}`;
    case 'version_migrate':
      return `Migrada para ${event.toStepName ?? 'nova versão'}`;
    case 'transition':
      return event.transitionLabel
        ? `${event.transitionLabel} → ${event.toStepName ?? ''}`.trim()
        : `${event.fromStepName ?? ''} → ${event.toStepName ?? ''}`.trim();
  }
}

/** Linha do tempo interna das passagens entre postos e etapas da ocorrência. */
export function StepTimeline({ history }: { history: readonly OccurrenceStepEventRow[] }) {
  if (history.length === 0) return null;

  return (
    <ol className={styles.timeline} aria-label="Histórico de etapas">
      {history.map((event) => {
        const at = new Date(event.createdAt);
        const time = at.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
        const meta = [
          `${formatDayMonth(at)} às ${time}`,
          event.toDepartmentName ? `Secretaria: ${event.toDepartmentName}` : null,
          event.actorName,
        ]
          .filter(Boolean)
          .join(' · ');

        return (
          <li key={event.id} className={styles.event}>
            <span className={styles.eventTitle}>{eventHeadline(event)}</span>
            <span className={styles.eventMeta}>{meta}</span>
            {event.comment ? <p className={styles.eventComment}>{event.comment}</p> : null}
          </li>
        );
      })}
    </ol>
  );
}
