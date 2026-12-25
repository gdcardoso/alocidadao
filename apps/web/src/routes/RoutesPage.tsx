import { ApiError } from '@alocidadao/api-client';
import { routeProgressText, type RouteRow } from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useLocation, useNavigate } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatDayMonth } from '../format/date';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { CardMeta } from '../ui/CardMeta';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { LoadError } from '../ui/LoadError';
import { Tabs } from '../ui/Tabs';
import { TopBar } from '../ui/TopBar';
import styles from '../lists/Lists.module.css';
import { routesKey } from './route-keys';

const dueText = (row: RouteRow) => `até ${formatDayMonth(new Date(row.dueAt))}`;

/** Linha de apoio do cartão do celular: equipe e prazo. */
function routeCardMeta(row: RouteRow) {
  return <CardMeta items={[row.teamName, dueText(row)]} />;
}

/** Roteiros (#13): os em andamento e os encerrados, com o andamento das paradas. */
export function RoutesPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const navigate = useNavigate();
  const closed = useLocation().pathname.endsWith('/encerrados');
  const state = closed ? 'closed' : 'open';
  const list = useQuery({
    queryKey: routesKey(tenantId, state),
    queryFn: () => session.withAuth(() => api.panelRoutes(tenantId, { state })),
    placeholderData: keepPreviousData,
  });
  const rows = list.data?.items ?? [];
  const error = list.error
    ? list.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  const columns: DataTableColumn<RouteRow>[] = [
    {
      key: 'name',
      header: 'Roteiro',
      width: 240,
      render: (row) => (
        <div className={styles.cellText}>
          <strong>{row.name}</strong>
          <span className={styles.protocol}>Secretaria: {row.departmentName}</span>
        </div>
      ),
    },
    { key: 'team', header: 'Equipe', width: 180, cardHide: true, render: (row) => row.teamName },
    { key: 'due', header: 'Prazo', width: 120, cardHide: true, render: dueText },
    {
      key: 'progress',
      header: 'Andamento',
      width: 260,
      render: (row) => routeProgressText(row),
    },
  ];

  return (
    <div className={styles.page}>
      <TopBar
        title="Roteiros"
        subtitle={
          list.data
            ? `${rows.length === 1 ? '1 roteiro' : `${rows.length} roteiros`} ${
                closed ? (rows.length === 1 ? 'encerrado' : 'encerrados') : 'em andamento'
              }`
            : undefined
        }
        tabs={
          <Tabs
            inline
            label="Roteiros"
            items={[
              { to: '/roteiros', label: 'Em andamento' },
              { to: '/roteiros/encerrados', label: 'Encerrados' },
            ]}
          />
        }
      />
      <div className={styles.area}>
        <div className={styles.content}>
          {error ? <LoadError message={error} onRetry={() => void list.refetch()} /> : null}
          {list.data && rows.length === 0 ? (
            <p className={styles.state}>
              {closed
                ? 'Nenhum roteiro encerrado.'
                : 'Nenhum roteiro em andamento. Monte um na Triagem: selecione ocorrências próximas e use "Criar roteiro".'}
            </p>
          ) : null}
          {rows.length > 0 ? (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => `Abrir o roteiro ${row.name}`}
              onRowClick={(row) => void navigate(`/roteiros/${row.id}`)}
              cardMeta={routeCardMeta}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
