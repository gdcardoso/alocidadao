import { ApiError } from '@alocidadao/api-client';
import { deadlineTag, IMPEDIMENT_REASON_LABELS, type WorkQueueItem } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { OctagonAlert } from 'lucide-react';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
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
import { ImpedimentDetailView } from './ImpedimentDetail';
import { impedimentQueueKey } from './impediment-keys';
import { RiskBadge } from '../ui/RiskBadge';
import styles from './ImpedimentsPage.module.css';

function subtitle(total: number): string {
  return total === 1
    ? '1 atividade nas categorias das suas secretarias que a equipe não conseguiu resolver. Decida o próximo passo.'
    : `${total} atividades nas categorias das suas secretarias que a equipe não conseguiu resolver. Decida o próximo passo.`;
}

/** W4 · Impedimentos: fila de atividades que o agente não conseguiu resolver, com o detalhe ao lado. */
export function ImpedimentsPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const now = useNow();
  const queue = useQuery({
    queryKey: impedimentQueueKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelImpediments(tenantId)),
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

  // Mesma regra da Revisão: o prazo com a faixa das filas, e a espera neutra em cima.
  function renderCard(item: WorkQueueItem) {
    const reason = item.impedimentReason ? IMPEDIMENT_REASON_LABELS[item.impedimentReason] : null;
    const place = [item.address, item.departmentName, item.teamName].filter(Boolean).join(' · ');
    return (
      <>
        <span className={styles.cardTop}>
          <span className={styles.category}>{item.categoryName}</span>
          {item.hasRisk ? <RiskBadge size="sm" /> : null}
        </span>
        {/* O número que o cidadão fala ao telefone, como nas outras filas (J07). */}
        {item.protocol ? <span className={styles.protocol}>{item.protocol}</span> : null}
        {/* Mesma linha da Revisão: local, secretaria e equipe. */}
        <span className={styles.address} title={place}>
          {place}
        </span>
        <span className={styles.reason}>
          <OctagonAlert size={13} aria-hidden="true" />
          {reason ?? IMPEDIMENT_REASON_LABELS.other}
        </span>
        <span className={styles.wait}>
          impedida {formatElapsed(new Date(item.statusSince), now)}
        </span>
        {item.dueAt ? (
          <LateText band={bandOf(item)}>
            {/* O prazo é o da etapa atual: a decisão de quem está no painel, não da equipe. */}
            {ownedDeadline('Decisão', deadlineTag(item.dueAt, now))}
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
              ? '1 impedida: decida o próximo passo.'
              : `${data.total} impedidas: decida o próximo passo.`
            : undefined
        }
        tabs={<QueueTabs />}
      />
      {error ? (
        <div className={styles.state}>
          <LoadError message={error} onRetry={() => void queue.refetch()} />
        </div>
      ) : null}
      {data ? (
        <WorkQueueLayout
          items={data.items}
          renderCard={renderCard}
          renderDetail={(id) => <ImpedimentDetailView key={id} workOrderId={id} />}
          empty={<EmptyQueue current="impeded" text="Nenhum impedimento." />}
        />
      ) : null}
    </div>
  );
}
