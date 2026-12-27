import type { UtilityPendingItem } from '@alocidadao/shared';
import { ApiError } from '@alocidadao/api-client';
import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
import { useNow } from '../format/use-now';
import styles from '../lists/Lists.module.css';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ShortcutsHint } from '../ui/ShortcutsHint';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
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
 * Aba "Concessionária" de Minha fila (#14): ocorrências pendentes no alcance, das que esperam há
 * mais tempo para as mais novas, com a gaveta do ponto (`?ocorrencia=`, também o destino do
 * lembrete do sino). Sem prazo: a espera não é atraso da prefeitura.
 */
export function UtilityPendingPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const occurrenceId = params.get('ocorrencia');
  const now = useNow();

  // A chave começa com 'utility-pending': as ações do painel invalidam esse prefixo.
  const list = useQuery({
    queryKey: ['utility-pending', tenantId],
    queryFn: () => session.withAuth(() => api.panelUtilityPending(tenantId)),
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
                onRowClick={(row) =>
                  setParams(
                    (previous) => {
                      const search = new URLSearchParams(previous);
                      search.set('ocorrencia', row.occurrenceId);
                      return search;
                    },
                    { replace: true },
                  )
                }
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
