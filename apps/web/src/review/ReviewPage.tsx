import { ApiError } from '@alocidadao/api-client';
import { WORK_QUEUE_SORTS, deadlineTag, type WorkQueueItem } from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
import { formatOpened } from '../format/opened';
import { useQueueSort } from '../lists/use-queue-sort';
import { SortSelect } from '../ui/SortSelect';
import { useNow } from '../format/use-now';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import { EmptyQueue } from '../ui/EmptyQueue';
import { queueBands } from '../ui/late-band';
import { ownedDeadline } from '../format/owned-deadline';
import { LateText } from '../ui/LateText';
import { TopBar } from '../ui/TopBar';
import { LoadError } from '../ui/LoadError';
import { WorkQueueLayout } from '../work/WorkQueueLayout';
import { ReviewDetailView } from './ReviewDetail';
import { reviewQueueKey } from './review-keys';
import { RiskBadge } from '../ui/RiskBadge';
import styles from './ReviewPage.module.css';

function subtitle(total: number): string {
  return total === 1
    ? '1 atendimento concluído das suas secretarias. O cidadão só recebe depois que você publicar.'
    : `${total} atendimentos concluídos das suas secretarias. O cidadão só recebe depois que você publicar.`;
}

/** W3 · Aguardando revisão: fila de atividades concluídas, com o detalhe ao lado. */
export function ReviewPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const now = useNow();
  const { choice: sort, setSort, announcement } = useQueueSort(WORK_QUEUE_SORTS);
  const queue = useQuery({
    // A chave começa com a da fila: as decisões invalidam esse prefixo.
    queryKey: [...reviewQueueKey(tenantId), sort.sort, sort.order],
    // Trocar a ordem mantém a lista (e o detalhe aberto) até a nova chegar.
    placeholderData: keepPreviousData,
    queryFn: () =>
      session.withAuth(() => api.panelReviews(tenantId, { sort: sort.sort, order: sort.order })),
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
          {item.hasRisk ? <RiskBadge size="sm" /> : null}
        </span>
        {/* O número que o cidadão fala ao telefone, como nas outras filas (J07). */}
        {item.protocol ? <span className={styles.protocol}>{item.protocol}</span> : null}
        {/* Abertura: o primeiro relato da ocorrência (#49). */}
        {item.openedAt ? (
          <time className={styles.protocol} dateTime={item.openedAt}>
            {formatOpened(new Date(item.openedAt), now)}
          </time>
        ) : null}
        <span className={styles.meta} title={meta}>
          {meta}
        </span>
        {/* Rótulo à vista (antes era só a ampulheta): de quando conta e o que mede. */}
        <span className={styles.wait}>concluída {formatElapsed(since, now)}</span>
        {item.dueAt ? (
          // Pelo prazo mais próximo, as mais atrasadas já estão no topo (A304).
          <LateText band={bandOf(item)} marker={!(sort.sort === 'due' && sort.order === 'asc')}>
            {/* O prazo é o da etapa atual: a decisão de quem está no painel, não da equipe. */}
            {ownedDeadline('Revisão', deadlineTag(item.dueAt, now))}
          </LateText>
        ) : null}
      </>
    );
  }

  return (
    <div className={styles.page}>
      <TopBar
        title="Minha fila"
        subtitle={data ? subtitle(data.total) : undefined}
        // A linha curta guarda o número, que é o que importa no celular baixo.
        subtitleShort={
          data
            ? data.total === 1
              ? '1 para revisar antes do cidadão.'
              : `${data.total} para revisar antes do cidadão.`
            : undefined
        }
        tabs={<QueueTabs />}
        actions={<SortSelect allowed={WORK_QUEUE_SORTS} choice={sort} onChange={setSort} />}
      />
      <p role="status" className={styles.srOnly}>
        {announcement}
      </p>
      {error ? (
        <div className={styles.state}>
          <LoadError message={error} onRetry={() => void queue.refetch()} />
        </div>
      ) : null}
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
