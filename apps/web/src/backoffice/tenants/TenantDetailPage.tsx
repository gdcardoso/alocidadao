import { PLAN_LABELS, STAFF_AUDIT_ACTION_LABELS, type TenantDetail } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { FilePenLine, ScrollText, Users } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router';
import { api } from '../../api';
import { formatLastActive } from '../../format/last-active';
import { useNow } from '../../format/use-now';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { useSession } from '../../session/SessionProvider';
import { setSupportTenant } from '../../session/support-tenant';
import { generalErrorMessage } from '../../teams/team-errors';
import { Button } from '../../ui/Button';
import tabStyles from '../../ui/Tabs.module.css';
import { useActiveTabInView } from '../../ui/use-active-tab-in-view';
import { useToast } from '../../ui/Toast';
import { useBackofficeContext } from '../use-backoffice-context';
import { formatCount, formatDays, formatIsoDate } from './format';
import { StatCard } from './StatCard';
import styles from './TenantDetailPage.module.css';
import { AuditTab } from './tabs/AuditTab';
import { CategoriesTab } from './tabs/CategoriesTab';
import { CitizensTab } from './tabs/CitizensTab';
import { ContractTab } from './tabs/ContractTab';
import { ManagersTab } from './tabs/ManagersTab';
import { ParametersTab } from './tabs/ParametersTab';
import { StationsTab } from './tabs/StationsTab';
import { TeamsTab } from './tabs/TeamsTab';
import { WorkflowsTab } from './tabs/WorkflowsTab';
import {
  TENANT_TAB_GROUPS,
  TENANT_TABS,
  tabFromSearch,
  tabSearch,
  type TenantTab,
} from './tenant-tabs';
import { tenantAlerts } from './tenant-alert';
import { TenantAlertLine } from './TenantAlertLine';
import { TenantStatusActions } from './TenantStatusActions';
import { TenantStatusBadge } from './TenantStatusBadge';
import { textAsMeta } from '../../ui/text-as-meta';
import { lateSummary } from '../../ui/late-band';
import { useDocumentTitle } from '../../ui/use-document-title';

const SUSPENDED_ENTER_MESSAGE = 'Reative a prefeitura para entrar no painel.';
const FALLBACK_ACTION_LABEL = 'Fez uma alteração';

function countLabel(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`;
}

/** "GO · IBGE 5208707 · central 156 · cliente desde 1 nov 2026 · plano Completo". */
function subtitleOf(tenant: TenantDetail): string {
  const parts = [`${tenant.state} · IBGE ${tenant.ibgeCode}`];
  // A central é dado da prefeitura, não do contrato (A292): fica no cabeçalho.
  if (tenant.centralPhone) parts.push(`central ${tenant.centralPhone}`);
  if (tenant.contract) {
    parts.push(`cliente desde ${formatIsoDate(tenant.contract.startsOn)}`);
    parts.push(`plano ${PLAN_LABELS[tenant.contract.plan]}`);
  }
  return parts.join(' · ');
}

type StaffAction = { action: string; staffName: string; at: string };

/**
 * Junta a mesma ação da mesma pessoa em sequência (a mais recente fica com a hora) e devolve os
 * 5 primeiros grupos: cinco "Consultou os cidadãos" seguidos escondiam o que importava.
 */
function groupStaffActions(items: readonly StaffAction[], max = 5) {
  const groups: (StaffAction & { count: number; more: boolean })[] = [];
  for (const item of items) {
    const last = groups.at(-1);
    if (last && last.action === item.action && last.staffName === item.staffName) last.count += 1;
    else groups.push({ ...item, count: 1, more: false });
  }
  // A API manda até 30: o grupo que chega ao fim de uma lista cheia pode continuar além dela.
  const last = groups.at(-1);
  if (last && items.length >= STAFF_ACTIONS_FETCHED) last.more = true;
  return groups.slice(0, max);
}

/** Quantas ações a API manda (`apps/api/src/backoffice/tenants.ts`). */
const STAFF_ACTIONS_FETCHED = 30;

function actionLabel(action: string): string {
  return (STAFF_AUDIT_ACTION_LABELS as Record<string, string>)[action] ?? FALLBACK_ACTION_LABEL;
}

interface SummaryRow {
  label: string;
  value: string;
  manage?: { tab: TenantTab };
}

/** P3: detalhe da prefeitura, com as abas escolhidas por `?aba=`. */
export function TenantDetailPage() {
  const { id = '' } = useParams();
  const { session } = useSession();
  const navigate = useNavigate();
  const toast = useToast();
  const queryClient = useQueryClient();
  const context = useBackofficeContext();
  const [entering, setEntering] = useState(false);
  const now = useNow();
  const [searchParams] = useSearchParams();

  const query = useQuery({
    queryKey: ['backoffice', 'tenant', id],
    queryFn: () => session.withAuth(() => api.backofficeTenant(id)),
  });
  const tenant = query.data;
  useDocumentTitle(tenant?.displayName ?? null);
  // No celular a faixa de abas rola de lado: a ativa não fica fora da vista (as abas só existem
  // depois que a prefeitura carrega, por isso a chave inclui o carregamento).
  const tabsRef = useRef<HTMLElement>(null);
  useActiveTabInView(tabsRef, `${tabFromSearch(searchParams)}:${tenant ? 'ok' : ''}`);

  const enter = useMutation({
    mutationFn: (_target: string) => session.withAuth(() => api.backofficeEnterSupport(id)),
    onSuccess: (_result, target) => {
      setSupportTenant({ tenantId: id, displayName: tenant?.displayName ?? '' });
      void navigate(target);
    },
    onError: async (error) => {
      setEntering(false);
      if (errorCode(error) === 'tenant_suspended') {
        toast.show(SUSPENDED_ENTER_MESSAGE);
        await queryClient.invalidateQueries({ queryKey: ['backoffice'] });
      } else {
        toast.show(generalErrorMessage(error));
      }
    },
  });

  const enterAt = (target: string) => {
    setEntering(true);
    enter.mutate(target);
  };

  if (query.isError) {
    return (
      <main className={styles.content}>
        <div role="alert" className={styles.error}>
          <p>Não foi possível carregar a prefeitura.</p>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      </main>
    );
  }
  if (!tenant) return null;

  const isAdmin = context.data?.platformRole === 'admin';
  const visibleTabs = TENANT_TABS.filter((def) => !def.adminOnly || isAdmin);
  const requested = tabFromSearch(searchParams);
  // Aba só do admin: sem o papel (ou ainda sem saber), cai na Visão geral.
  const activeTab = visibleTabs.some((def) => def.key === requested) ? requested : 'overview';
  const visibleGroups = TENANT_TAB_GROUPS.map((group) => ({
    ...group,
    tabs: group.tabs.filter((key) => visibleTabs.some((def) => def.key === key)),
  })).filter((group) => group.tabs.length > 0);
  const activeGroup = visibleGroups.find((group) => group.tabs.includes(activeTab));

  const { stats, contract } = tenant;
  const people: SummaryRow[] = [
    {
      label: 'Equipes',
      value: countLabel(stats.teamCount, 'ativa', 'ativas'),
      manage: { tab: 'teams' },
    },
    {
      label: 'Agentes',
      value:
        countLabel(stats.activeAgentCount, 'ativo', 'ativos') +
        (stats.invitedAgentCount > 0
          ? ` · ${countLabel(stats.invitedAgentCount, 'convidado', 'convidados')}`
          : ''),
      manage: { tab: 'teams' },
    },
    {
      label: 'Gestores',
      value:
        formatCount(stats.managerCount) +
        (stats.adminCount > 0 ? ` · ${countLabel(stats.adminCount, 'admin', 'admins')}` : ''),
      manage: { tab: 'managers' },
    },
    {
      label: 'Categorias',
      value: countLabel(stats.activeCategoryCount, 'ativa', 'ativas'),
      manage: { tab: 'categories' },
    },
  ];
  const contractRows: SummaryRow[] = [
    { label: 'Plano', value: contract ? PLAN_LABELS[contract.plan] : '—' },
    {
      label: 'Vigência',
      value: contract
        ? contract.endsOn
          ? `${formatIsoDate(contract.startsOn)} a ${formatIsoDate(contract.endsOn)}`
          : `desde ${formatIsoDate(contract.startsOn)}`
        : '—',
    },
    {
      label: 'Gestores e agentes',
      value: contract
        ? `${stats.panelUserCount} em uso, de ${contract.includedPanelUsers} no plano`
        : String(stats.panelUserCount),
    },
  ];

  const late = stats.lateCount > 0;
  // O atraso já está no cartão "Na triagem e em atendimento", logo acima: a linha de alertas fica
  // com o resto (impedidas, categorias), sem repetir a frase.
  const alerts = tenantAlerts({ ...stats, lateCount: 0 }, now);

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <div className={styles.titles}>
            <div className={styles.titleLine}>
              <h1 className={styles.title}>{tenant.displayName}</h1>
              <TenantStatusBadge status={tenant.status} />
            </div>
            <p className={styles.subtitle}>{textAsMeta(subtitleOf(tenant))}</p>
          </div>
          {context.data ? (
            <TenantStatusActions
              tenantId={tenant.id}
              displayName={tenant.displayName}
              status={tenant.status}
              isAdmin={context.data.platformRole === 'admin'}
              entering={entering}
              onEnter={() => enterAt('/mapa')}
              readiness={tenant.stats}
            />
          ) : null}
        </div>
        <nav ref={tabsRef} className={styles.tabs} aria-label="Seções">
          {visibleGroups.map((group) => {
            const active = group === activeGroup;
            return (
              <Link
                key={group.key}
                to={tabSearch(group.tabs[0]!) || '?'}
                className={`${tabStyles.tab} ${active ? tabStyles.active : ''}`}
                aria-current={active ? 'page' : undefined}
              >
                {group.label}
              </Link>
            );
          })}
        </nav>
      </header>

      <main className={styles.content}>
        {activeGroup && activeGroup.tabs.length > 1 ? (
          <nav className={styles.subTabs} aria-label={activeGroup.label}>
            {activeGroup.tabs.map((key) => {
              const def = visibleTabs.find((item) => item.key === key)!;
              const active = key === activeTab;
              return (
                <Link
                  key={key}
                  to={tabSearch(key)}
                  className={`${styles.subTab} ${active ? styles.subTabActive : ''}`}
                  aria-current={active ? 'page' : undefined}
                >
                  {def.label}
                </Link>
              );
            })}
          </nav>
        ) : null}
        {activeTab === 'contract' && context.data ? (
          <ContractTab key={tenant.id} tenant={tenant} isAdmin={isAdmin} />
        ) : null}
        {activeTab === 'teams' ? (
          <TeamsTab tenant={tenant} isAdmin={isAdmin} onOpenPanel={enterAt} />
        ) : null}
        {activeTab === 'managers' ? (
          <ManagersTab tenant={tenant} isAdmin={isAdmin} onOpenPanel={enterAt} />
        ) : null}
        {activeTab === 'stations' ? <StationsTab tenant={tenant} isAdmin={isAdmin} /> : null}
        {activeTab === 'workflows' ? <WorkflowsTab tenant={tenant} isAdmin={isAdmin} /> : null}
        {activeTab === 'categories' ? (
          <CategoriesTab tenant={tenant} isAdmin={isAdmin} onOpenPanel={enterAt} />
        ) : null}
        {activeTab === 'parameters' ? <ParametersTab tenant={tenant} isAdmin={isAdmin} /> : null}
        {activeTab === 'citizens' ? <CitizensTab tenant={tenant} isAdmin={isAdmin} /> : null}
        {activeTab === 'audit' ? <AuditTab tenant={tenant} isAdmin={isAdmin} /> : null}
        {activeTab === 'overview' ? (
          <>
            <div className={styles.cards}>
              <StatCard
                label="Cidadãos"
                value={formatCount(stats.citizenCount)}
                help="fizeram ao menos 1 relato"
              />
              <StatCard
                label="Na triagem e em atendimento"
                value={formatCount(stats.openCount)}
                // O atraso pelo prazo da etapa, o mesmo número que a prefeitura vê (A322).
                help={
                  late ? lateSummary(stats.lateCount, stats.oldestDueAt, now) : 'nenhuma atrasada'
                }
                tone={late ? 'warning' : undefined}
              />
              <StatCard
                label="Aguardando revisão"
                value={formatCount(stats.awaitingReviewCount)}
                help="serviços para o gestor conferir"
              />
              <StatCard
                label="Tempo médio até a conclusão"
                value={formatDays(stats.avgResolutionDays)}
                help={
                  stats.avgResolutionDays === null
                    ? 'nenhuma concluída nos últimos 30 dias'
                    : 'últimos 30 dias'
                }
              />
            </div>

            {/* Os mesmos alertas da lista de prefeituras, da mesma conta (A287). */}
            {alerts.length > 0 ? (
              <ul className={styles.alerts} aria-label="Alertas da prefeitura">
                {alerts.map((alert) => (
                  <li key={alert.text}>
                    <TenantAlertLine alert={alert} />
                  </li>
                ))}
              </ul>
            ) : null}

            <div className={styles.blocks}>
              <section className={styles.block} aria-labelledby="block-people">
                <h2 id="block-people" className={styles.blockTitle}>
                  <Users size={18} aria-hidden />
                  Pessoas da prefeitura
                </h2>
                {people.map((row) => (
                  <div key={row.label} className={styles.row}>
                    <span className={styles.rowLabel}>{row.label}</span>
                    <span className={styles.rowValue}>{row.value}</span>
                    {row.manage ? (
                      <Link
                        className={styles.manage}
                        aria-label={`Gerenciar ${row.label.toLowerCase()}`}
                        to={tabSearch(row.manage.tab)}
                      >
                        Gerenciar
                      </Link>
                    ) : null}
                  </div>
                ))}
              </section>

              <section className={styles.block} aria-labelledby="block-contract">
                <h2 id="block-contract" className={styles.blockTitle}>
                  <FilePenLine size={18} aria-hidden />
                  Contrato
                </h2>
                {contractRows.map((row) => (
                  <div key={row.label} className={styles.row}>
                    <span className={styles.rowLabel}>{row.label}</span>
                    <span className={styles.rowValue}>{row.value}</span>
                  </div>
                ))}
              </section>

              <section className={styles.block} aria-labelledby="block-audit">
                <h2 id="block-audit" className={styles.blockTitle}>
                  <ScrollText size={18} aria-hidden />
                  Últimas ações da equipe Alô Cidadão
                </h2>
                {tenant.recentStaffActions.length === 0 ? (
                  <p className={styles.empty}>Nenhuma ação da equipe Alô Cidadão ainda.</p>
                ) : (
                  <ul className={styles.actionsList}>
                    {groupStaffActions(tenant.recentStaffActions).map((item, index) => (
                      <li key={`${item.at}-${index}`} className={styles.actionItem}>
                        <span className={styles.actionName}>
                          {actionLabel(item.action)}
                          {item.count > 1
                            ? ` · ${item.count} vezes${item.more ? ' ou mais' : ''}`
                            : ''}
                        </span>
                        <span className={styles.actionMeta}>
                          {`${item.staffName} · ${formatLastActive(new Date(item.at), now)}${item.count > 1 ? ' (a última)' : ''}`}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </>
        ) : null}
      </main>
    </div>
  );
}
