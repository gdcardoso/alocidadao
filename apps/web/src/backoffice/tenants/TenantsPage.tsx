import { PLAN_LABELS, type TenantSummary } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
import { useNavigate } from 'react-router';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';
import { Button } from '../../ui/Button';
import { CardMeta } from '../../ui/CardMeta';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { TopBar } from '../../ui/TopBar';
import { useBackofficeContext } from '../use-backoffice-context';
import { currentMonthName, formatCount, formatDays, previousMonthName } from './format';
import { useNow } from '../../format/use-now';
import { StatCard } from './StatCard';
import { tenantAlerts } from './tenant-alert';
import { TenantAlertLine } from './TenantAlertLine';
import { TenantStatusBadge } from './TenantStatusBadge';
import styles from './TenantsPage.module.css';

function plural(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

function subtitleOf(total: number, active: number, onboarding: number, suspended: number) {
  const parts: string[] = [];
  if (active > 0) parts.push(plural(active, 'ativa', 'ativas'));
  if (onboarding > 0) parts.push(`${onboarding} em implantação`);
  if (suspended > 0) parts.push(plural(suspended, 'suspensa', 'suspensas'));
  const head = plural(total, 'prefeitura', 'prefeituras');
  return parts.length > 0 ? `${head} · ${parts.join(', ')}` : head;
}

/**
 * O mês anterior inteiro, em número: o percentual comparava o mês em curso com um fechado e, no
 * dia 25, dizia "-100% sobre novembro" para um mês que ainda não acabou.
 */
function previousMonthText(previous: number, now: Date): string {
  const month = previousMonthName(now);
  return previous === 0 ? `nenhuma em ${month}` : `${formatCount(previous)} em ${month} inteiro`;
}

/** Ordem da API: ativas, em implantação e suspensas, cada grupo por nome. */
export function TenantsPage() {
  const now = useNow();
  const { session } = useSession();
  const navigate = useNavigate();
  const context = useBackofficeContext();
  const query = useQuery({
    queryKey: ['backoffice', 'tenants'],
    queryFn: () => session.withAuth(() => api.backofficeTenants()),
  });

  const openTenant = (row: TenantSummary) => void navigate(`/backoffice/prefeituras/${row.id}`);

  /**
   * Cartão do celular: "Completo · 3 cidadãos · 15 em aberto", com o selo só quando a prefeitura
   * não está ativa, e o alerta numa linha própria, em destaque.
   */
  const tenantCardMeta = (row: TenantSummary) => {
    const alerts = tenantAlerts(row, now);
    return (
      <>
        <CardMeta
          items={[
            row.status === 'active' ? null : <TenantStatusBadge key="status" status={row.status} />,
            row.plan ? PLAN_LABELS[row.plan] : null,
            `${formatCount(row.citizenCount)} ${row.citizenCount === 1 ? 'cidadão' : 'cidadãos'}`,
            `${formatCount(row.openCount)} em aberto`,
          ]}
        />
        {alerts.map((alert) => (
          <TenantAlertLine key={alert.text} alert={alert} className={styles.cardAlert} />
        ))}
      </>
    );
  };

  const columns: DataTableColumn<TenantSummary>[] = [
    {
      key: 'name',
      header: 'Prefeitura',
      width: 230,
      render: (row) => (
        <div className={styles.name}>
          <span className={styles.nameMain}>{row.displayName}</span>
          <span className={styles.nameSub}>{row.state}</span>
        </div>
      ),
    },
    {
      key: 'status',
      cardHide: true,
      header: 'Status',
      width: 120,
      render: (row) => <TenantStatusBadge status={row.status} />,
    },
    {
      key: 'plan',
      cardHide: true,
      header: 'Plano',
      width: 120,
      // Sai no tablet (768–1279) para a tabela caber sem a coluna presa cobrir os Alertas.
      secondary: true,
      render: (row) => (row.plan ? PLAN_LABELS[row.plan] : '—'),
    },
    {
      key: 'citizens',
      cardHide: true,
      header: 'Cidadãos',
      width: 100,
      render: (row) => formatCount(row.citizenCount),
    },
    {
      key: 'open',
      header: 'Em aberto',
      width: 90,
      cardHide: true,
      render: (row) => formatCount(row.openCount),
    },
    {
      key: 'avg',
      cardHide: true,
      header: 'Tempo médio',
      width: 110,
      secondary: true,
      render: (row) => formatDays(row.avgResolutionDays),
    },
    {
      key: 'alert',
      cardHide: true,
      header: 'Alertas',
      width: 250,
      render: (row) => {
        const alerts = tenantAlerts(row, now);
        if (alerts.length === 0) return <span className={styles.none}>—</span>;
        return (
          <span className={styles.alerts}>
            {alerts.map((alert) => (
              <TenantAlertLine key={alert.text} alert={alert} />
            ))}
          </span>
        );
      },
    },
  ];

  const data = query.data;
  const overview = data?.overview;

  return (
    <>
      <TopBar
        title="Prefeituras"
        subtitle={
          overview && data
            ? subtitleOf(
                data.items.length,
                overview.activeTenants,
                overview.onboardingTenants,
                overview.suspendedTenants,
              )
            : undefined
        }
        actions={
          context.data?.platformRole === 'admin' ? (
            <Button
              size="md"
              icon={<Plus size={16} aria-hidden />}
              onClick={() => void navigate('/backoffice/prefeituras/nova')}
            >
              Nova prefeitura
            </Button>
          ) : undefined
        }
      />
      <main className={styles.content}>
        {query.isError ? (
          <div role="alert" className={styles.error}>
            <p>Não foi possível carregar as prefeituras.</p>
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : null}
        {overview && data ? (
          <>
            <div className={styles.cards}>
              <StatCard
                label="Prefeituras ativas"
                value={formatCount(overview.activeTenants)}
                help={
                  overview.onboardingTenants > 0
                    ? `+${overview.onboardingTenants} em implantação`
                    : undefined
                }
              />
              <StatCard
                label="Cidadãos"
                value={formatCount(overview.citizens)}
                help="fizeram ao menos 1 relato"
              />
              <StatCard
                // O mês pelo nome: "no mês" não dizia qual (A313).
                label={`Relatos em ${currentMonthName(now)}`}
                value={formatCount(overview.requestsThisMonth)}
                help={previousMonthText(overview.requestsLastMonth, now)}
              />
              <StatCard
                label="Tempo médio até a conclusão"
                value={formatDays(overview.avgResolutionDays)}
                // O traço diz por quê (A313).
                help={
                  overview.avgResolutionDays === null
                    ? 'nenhuma concluída nos últimos 30 dias'
                    : 'média das ativas, últimos 30 dias'
                }
              />
            </div>
            {data.items.length === 0 ? (
              <p className={styles.empty}>Nenhuma prefeitura cadastrada.</p>
            ) : (
              <DataTable
                columns={columns}
                rows={data.items}
                rowKey={(row) => row.id}
                rowLabel={(row) => `Abrir ${row.displayName}`}
                onRowClick={openTenant}
                cardMeta={tenantCardMeta}
              />
            )}
          </>
        ) : null}
      </main>
    </>
  );
}
