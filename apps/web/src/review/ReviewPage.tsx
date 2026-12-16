import { ApiError } from '@alocidadao/api-client';
import { deadlineTag, type WorkQueueItem } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { Hourglass } from 'lucide-react';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
import { useNow } from '../format/use-now';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import { EmptyQueue } from '../ui/EmptyQueue';
import { queueBands } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import { TopBar } from '../ui/TopBar';
import { WorkQueueLayout } from '../work/WorkQueueLayout';
import { ReviewDetailView } from './ReviewDetail';
import { reviewQueueKey } from './review-keys';
import styles from './ReviewPage.module.css';

function subtitle(total: number): string {
  return total === 1
    ? '1 atendimento concluído nas categorias dos seus postos. O cidadão só recebe depois que você publicar.'
    : `${total} atendimentos concluídos nas categorias dos seus postos. O cidadão só recebe depois que você publicar.`;
}

/** W3 · Aguardando revisão: fila de atividades concluídas, com o detalhe ao lado. */
export function ReviewPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const now = useNow();
  const queue = useQuery({
    queryKey: reviewQueueKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelReviews(tenantId)),
  });
  const data = queue.data;
  const error = queue.error
    ? queue.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  const bandOf = queueBands(
    data?.items ?? [],
    (item) => item.workOrderId,
    (item) => item.dueAt,
    now,
  );

  // O prazo (relógio único) vai em cima, com a mesma regra das filas; a espera desde a
  // conclusão fica neutra, como informação secundária.
  function renderCard(item: WorkQueueItem) {
    const since = new Date(item.statusSince);
    const meta = [item.address, item.departmentName, item.teamName].filter(Boolean).join(' · ');
    return (
      <>
        <span className={styles.cardTop}>
          <span className={styles.category}>{item.categoryName}</span>
          <span className={styles.wait}>
            <Hourglass size={14} aria-hidden="true" />
            <span className={styles.srOnly}>aguardando </span>
            {formatElapsed(since, now)}
          </span>
        </span>
        <span className={styles.meta}>{meta}</span>
        {item.dueAt ? (
          <LateText band={bandOf(item)}>{deadlineTag(item.dueAt, now)}</LateText>
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.page}>
      <TopBar
        title="Minha fila"
        subtitle={data ? subtitle(data.total) : undefined}
        tabs={<QueueTabs />}
      />
      {error ? <p className={styles.state}>{error}</p> : null}
      {data ? (
        <WorkQueueLayout
          items={data.items}
          renderCard={renderCard}
          renderDetail={(id) => <ReviewDetailView key={id} workOrderId={id} />}
          empty={
            <EmptyQueue current="awaitingReview" text="Nenhum atendimento aguardando revisão." />
          }
        />
      ) : null}
    </div>
  );
}
