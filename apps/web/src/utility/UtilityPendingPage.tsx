import { UTILITY_PENDING_SORTS, type UtilityPendingItem } from '@alocidadao/shared';
import { ApiError } from '@alocidadao/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
import { formatOpened } from '../format/opened';
import { ariaSort } from '../lists/queue-sort';
import { useQueueSort } from '../lists/use-queue-sort';
import { SortHeader } from '../ui/SortHeader';
import { useNow } from '../format/use-now';
import styles from '../lists/Lists.module.css';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ShortcutsHint } from '../ui/ShortcutsHint';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useOpenOccurrencePage } from '../occurrence/occurrence-page';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import { CategorySquare } from '../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { EmptyQueue } from '../ui/EmptyQueue';
import { LoadError } from '../ui/LoadError';
import { TopBar } from '../ui/TopBar';

function subtitle(total: number): string {
  if (total === 0) return 'Nenhuma ocorrência aguarda concessionária.';
  return total === 1
    ? '1 ocorrência aguarda a concessionária responsável.'
    : `${total} ocorrências aguardam a concessionária responsável.`;
}

/**
 * Linha curta do celular baixo. A concessionária não é sempre a de água e esgoto (iluminação vai
 * para a de energia), então nenhum texto nomeia o serviço (J03).
 */
function subtitleShort(total: number): string {
  // Vazia, a área já diz que nada aguarda: a linha curta só nomeia a fila.
  if (total === 0) return 'Fila das concessionárias.';
  return total === 1 ? '1 aguarda a concessionária.' : `${total} aguardam a concessionária.`;
}

/**
 * Aba "Concessionária" de Minha fila (#14): ocorrências pendentes no alcance, da abertura mais
 * recente para a mais antiga (#49; o título "Ocorrência" inverte), com a gaveta do ponto
 * (`?ocorrencia=`, também o destino do lembrete do sino). Sem prazo: a espera não é atraso da
 * prefeitura.
 */
export function UtilityPendingPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const openPage = useOpenOccurrencePage();
  const occurrenceId = params.get('ocorrencia');
  const now = useNow();

  const { choice: sort, sortBy, announcement } = useQueueSort(UTILITY_PENDING_SORTS);
  // A chave começa com 'utility-pending': as ações do painel invalidam esse prefixo.
  const list = useQuery({
    queryKey: ['utility-pending', tenantId, sort.sort, sort.order],
    // Trocar a ordem mantém a tabela (e o foco no título) até a nova chegar.
    placeholderData: keepPreviousData,
    queryFn: () =>
      session.withAuth(() =>
        api.panelUtilityPending(tenantId, { sort: sort.sort, order: sort.order }),
      ),
  });
  const data = list.data;
  const rows = data?.items ?? [];
  useRowShortcuts(
    rows.map((row) => row.occurrenceId),
    occurrenceId,
    (id) =>
      setParams(
        (previous) => {
          const search = new URLSearchParams(previous);
          search.set('ocorrencia', id);
          return search;
        },
        { replace: true },
      ),
  );
  const error = list.error
    ? list.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  const columns: DataTableColumn<UtilityPendingItem>[] = [
    {
      key: 'occurrence',
      header: 'Ocorrência',
      sortHeader: (
        <SortHeader
          label="Ocorrência"
          sortName="abertura"
          column="opened"
          choice={sort}
          onSort={sortBy}
        />
      ),
      ariaSort: ariaSort(sort, 'opened'),
      width: 200,
      render: (row) => (
        <div className={styles.cell}>
          <CategorySquare
            icon={row.icon ?? 'circle-ellipsis'}
            iconGroup={row.iconGroup}
            size={36}
          />
          <div className={styles.cellText}>
            <strong>{row.categoryName}</strong>
            <span className={styles.protocol}>{row.protocol}</span>
            {/* Abertura: o primeiro relato da ocorrência (#49). */}
            <time className={styles.protocol} dateTime={row.openedAt}>
              {formatOpened(new Date(row.openedAt), now)}
            </time>
          </div>
        </div>
      ),
    },
    { key: 'place', header: 'Local', width: 220, render: (row) => row.address ?? '—' },
    {
      key: 'department',
      header: 'Secretaria',
      width: 180,
      secondary: true,
      render: (row) => <span className={styles.muted}>{row.departmentName ?? '—'}</span>,
    },
    {
      key: 'since',
      header: 'Pendente',
      stacked: true,
      width: 180,
      render: (row) => (
        <div className={styles.activity}>
          <span>{formatElapsed(new Date(row.pendingSince), now)}</span>
          <span className={styles.elapsed}>
            {row.requestCount === 1 ? '1 relato' : `${row.requestCount} relatos`}
          </span>
        </div>
      ),
    },
  ];

  return (
    <div className={styles.page}>
      <TopBar
        title="Minha fila"
        subtitle={data ? subtitle(data.total) : undefined}
        subtitleShort={data ? subtitleShort(data.total) : undefined}
        tabs={<QueueTabs />}
      />
      <p role="status" className={styles.srOnly}>
        {announcement}
      </p>
      <div className={styles.area}>
        <div className={styles.content}>
          {error ? <LoadError message={error} onRetry={() => void list.refetch()} /> : null}
          {data && rows.length === 0 ? (
            <EmptyQueue
              current="utilityPending"
              text="Nenhuma ocorrência aguarda a concessionária."
            />
          ) : null}
          {rows.length > 0 ? (
            <>
              <DataTable
                cards={Boolean(occurrenceId)}
                columns={columns}
                rows={rows}
                rowKey={(row) => row.occurrenceId}
                rowLabel={(row) => `Abrir ${row.protocol}`}
                isSelected={(row) => row.occurrenceId === occurrenceId}
                rowId={(row) => row.occurrenceId}
                // O clique abre a tela cheia; J/K seguem abrindo a prévia ao lado (#47).
                onRowClick={(row) => openPage(row.occurrenceId, row.protocol)}
              />
              <p className={styles.footer}>
                Mostrando {rows.length} de {data?.total ?? rows.length}
                <ShortcutsHint />
              </p>
            </>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} beside />
      </div>
    </div>
  );
}
