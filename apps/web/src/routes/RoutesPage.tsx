import { ApiError } from '@alocidadao/api-client';
import { routeProgressText, type RouteRow } from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { ArrowRight, Route as RouteIcon } from 'lucide-react';
import { Link, useLocation, useNavigate } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { useNow } from '../format/use-now';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { CardMeta } from '../ui/CardMeta';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { LoadError } from '../ui/LoadError';
import { RiskBadge } from '../ui/RiskBadge';
import { Tabs } from '../ui/Tabs';
import { TopBar } from '../ui/TopBar';
import styles from '../lists/Lists.module.css';
import emptyStyles from '../ui/EmptyQueue.module.css';
import { routesKey } from './route-keys';
import { RouteDue } from './RouteDue';
import routeStyles from './RouteDetailPage.module.css';

/** Linha de apoio do cartão do celular: secretaria, equipe, prazo (com o tom de atraso) e andamento. */
function routeCardMeta(row: RouteRow, now: Date) {
  return (
    <CardMeta
      items={[
        row.departmentName,
        row.teamName,
        <RouteDue key="due" route={row} now={now} />,
        // "2 de 5 concluídas" e "1 com impedimento" quebram como itens próprios.
        ...routeProgressText(row).split(' · '),
      ]}
    />
  );
}

/**
 * Onde o nome se divide para o selo seguir o fim: a última palavra, ou as duas últimas quando é
 * uma data ("26 dez"), para o dia não ficar numa linha e o mês na outra.
 */
function nameCut(name: string) {
  const words = name.trimEnd().split(' ');
  const tailSize = words.length > 2 && /^\d{1,2}$/.test(words.at(-2)!) ? 2 : 1;
  return words.length - tailSize;
}

/** O nome sem o fim (com o espaço que o separa). */
function nameHead(name: string) {
  const words = name.trimEnd().split(' ');
  const cut = nameCut(name);
  return cut === 0 ? '' : `${words.slice(0, cut).join(' ')} `;
}

function nameTail(name: string) {
  return name.trimEnd().split(' ').slice(nameCut(name)).join(' ');
}

/** Roteiros (#13): os em andamento e os encerrados, com o andamento das paradas. */
export function RoutesPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const navigate = useNavigate();
  const closed = useLocation().pathname.endsWith('/encerrados');
  const state = closed ? 'closed' : 'open';
  const now = useNow();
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
          <span>
            <strong>{row.hasRisk ? nameHead(row.name) : row.name}</strong>
            {row.hasRisk ? (
              // A última palavra e o selo não se separam: se não cabem, descem juntos.
              <span className={routeStyles.nameTail}>
                <strong>{nameTail(row.name)}</strong>
                <RiskBadge size="sm" />
              </span>
            ) : null}
          </span>
          {/* No cartão a secretaria vai na linha de apoio, sem o rótulo. */}
          <span className={styles.protocol} data-table-only="">
            Secretaria: {row.departmentName}
          </span>
        </div>
      ),
    },
    { key: 'team', header: 'Equipe', width: 180, cardHide: true, render: (row) => row.teamName },
    {
      key: 'due',
      header: 'Prazo',
      width: 150,
      cardHide: true,
      render: (row) => <RouteDue route={row} now={now} />,
    },
    {
      key: 'progress',
      header: 'Andamento',
      width: 260,
      cardHide: true,
      render: (row) => routeProgressText(row),
    },
  ];

  return (
    <div className={styles.page}>
      <TopBar
        title="Roteiros"
        subtitle={
          // Vazio, o subtítulo "0 roteiros" só repetiria o aviso da área.
          list.data && rows.length > 0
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
            // O mesmo vazio das filas: ícone, título e o próximo passo (eram frases soltas).
            <section className={emptyStyles.empty} aria-labelledby="routes-empty-title">
              <span className={emptyStyles.markNeutral} aria-hidden="true">
                <RouteIcon size={26} />
              </span>
              <h2 id="routes-empty-title" className={emptyStyles.title}>
                {closed ? 'Nenhum roteiro encerrado' : 'Nenhum roteiro em andamento'}
              </h2>
              <p className={emptyStyles.text}>
                {closed
                  ? 'Os roteiros aparecem aqui quando todas as paradas terminam ou quando são encerrados.'
                  : 'Na Triagem, selecione ocorrências próximas e use “Criar roteiro”.'}
              </p>
              {closed ? null : (
                <Link to="/triagem" className={routeStyles.emptyLink}>
                  Ir para a Triagem
                  <ArrowRight size={16} aria-hidden="true" />
                </Link>
              )}
            </section>
          ) : null}
          {rows.length > 0 ? (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => `Abrir o roteiro ${row.name}`}
              onRowClick={(row) => void navigate(`/roteiros/${row.id}`)}
              cardMeta={(row) => routeCardMeta(row, now)}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
