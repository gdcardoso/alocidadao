import type { OccurrenceStepEventRow } from '@alocidadao/shared';
import { formatDayMonth } from '../format/date';
import styles from './WorkflowSection.module.css';

const OPENING_LABELS = {
  citizen: 'Aberta pelo cidadão',
  split: 'Separada de outra ocorrência',
} as const;

function eventHeadline(event: OccurrenceStepEventRow): string {
  switch (event.eventKind) {
    case 'enter': {
      // Entrada gravada depois (ocorrência anterior ao workflow): a etapa não é a de entrada.
      if (event.opening !== 'citizen' && event.opening !== 'split') return 'Aberta';
      const step = event.toStepName ?? 'etapa inicial';
      return `${OPENING_LABELS[event.opening]} → ${step}`;
    }
    case 'reclassify':
      return `Reclassificada → ${event.toStepName ?? 'nova etapa'}`;
    case 'version_migrate':
      return `Migrada para ${event.toStepName ?? 'nova versão'}`;
    case 'route_removed':
      return `Tirada do roteiro ${event.route?.name ?? ''}`.trim();
    case 'transition':
      return event.transitionLabel
        ? `${event.transitionLabel} → ${event.toStepName ?? ''}`.trim()
        : `${event.fromStepName ?? ''} → ${event.toStepName ?? ''}`.trim();
  }
}

/** Entrada no roteiro (#13), marcada na atribuição: "Entrou no roteiro X (parada n)". */
function routeNote(event: OccurrenceStepEventRow): string | null {
  if (event.eventKind === 'route_removed' || !event.route) return null;
  const position = event.route.position === null ? '' : ` (parada ${event.route.position})`;
  return `Entrou no roteiro ${event.route.name}${position}`;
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
            {routeNote(event) ? <p className={styles.eventComment}>{routeNote(event)}</p> : null}
            {/* Na saída do roteiro o comentário repete o título. */}
            {event.comment && event.eventKind !== 'route_removed' ? (
              <p className={styles.eventComment}>{event.comment}</p>
            ) : null}
            {event.photoUrls.length > 0 ? (
              // Fotos da transição (#11): links temporários; abrem em outra aba.
              <ul className={styles.eventPhotos} aria-label="Fotos da transição">
                {event.photoUrls.map((url, index) => (
                  <li key={url}>
                    <a href={url} target="_blank" rel="noreferrer">
                      <img src={url} alt={`Foto ${index + 1} da transição (abre em nova aba)`} />
                    </a>
                  </li>
                ))}
              </ul>
            ) : null}
          </li>
        );
      })}
    </ol>
  );
}
