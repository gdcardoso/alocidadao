import { MessageSquareWarning } from 'lucide-react';
import { formatDateTime } from '../format/date';
import type { PendingContest } from './contest';
import styles from './ContestCard.module.css';

/** Gaveta de ocorrência contestada (J01): o que o cidadão disse e o que tinha recebido antes. */
export function ContestCard({ contest }: { contest: PendingContest }) {
  return (
    <section className={styles.card} aria-labelledby="contest-title">
      <h3 id="contest-title" className={styles.title}>
        <MessageSquareWarning size={16} aria-hidden="true" />
        Contestada pelo cidadão
      </h3>
      <p className={styles.meta}>
        {formatDateTime(new Date(contest.at))} · o atendimento anterior não resolveu, segundo quem
        relatou
      </p>
      <p className={styles.note}>{contest.comment ?? 'Contestou sem comentário.'}</p>
      {contest.previousNote ? (
        <p className={styles.previous}>
          <span className={styles.previousLabel}>Tinha recebido: </span>
          {contest.previousNote}
        </p>
      ) : null}
    </section>
  );
}
