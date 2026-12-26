import type { DepartmentRow } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { departmentsKey } from '../managers/managers-keys';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { teamsKey } from '../teams/team-keys';
import { generalErrorMessage } from '../teams/team-errors';
import { Badge } from '../ui/Badge';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { Tabs } from '../ui/Tabs';
import { TopBar } from '../ui/TopBar';
import { activeAgentsByDepartment } from './active-agents';
import { CATEGORY_TABS } from './category-tabs';
import { SupportLinks } from '../support/SupportLinks';
import styles from './Categories.module.css';

/** W7 · aba Secretarias (somente leitura: as secretarias são escolhidas pela equipe Alô Cidadão). */
export function DepartmentsPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();

  const query = useQuery({
    queryKey: departmentsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelDepartments(tenantId)),
  });
  // Posto com equipes e nenhum agente ativo: ninguém recebe as atividades dele. Avisa aqui, onde
  // se vê o posto inteiro, e não só na hora de atribuir.
  const teamsQuery = useQuery({
    queryKey: teamsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelTeamsList(tenantId)),
  });
  const activeByDepartment = activeAgentsByDepartment(teamsQuery.data?.items ?? []);
  const noActiveAgent = (row: DepartmentRow) =>
    teamsQuery.data !== undefined && row.teamCount > 0 && !activeByDepartment.get(row.id);
  // Só as ligadas (RF-14): a desligada não tem mais uso na prefeitura.
  const rows = (query.data?.items ?? [])
    .filter((row) => row.active)
    .toSorted((a, b) => {
      if (a.kind !== b.kind) return a.kind === 'central' ? -1 : 1;
      return a.name.localeCompare(b.name, 'pt-BR');
    });

  const columns: DataTableColumn<DepartmentRow>[] = [
    {
      key: 'name',
      header: 'Secretaria',
      width: 340,
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
            <strong>{row.name}</strong>
            {row.kind === 'central' ? <Badge tone="primary">Central</Badge> : null}
            {noActiveAgent(row) ? <Badge tone="warning">Sem agente ativo</Badge> : null}
          </div>
          {row.description ? (
            <span className={styles.state} style={{ fontSize: 13 }}>
              {row.description}
            </span>
          ) : null}
        </div>
      ),
    },
    { key: 'categories', header: 'Categorias', width: 120, render: (r) => r.categoryCount },
    { key: 'teams', header: 'Equipes ativas', width: 120, render: (r) => r.teamCount },
    { key: 'managers', header: 'Gestores', width: 120, render: (r) => r.managerCount },
  ];

  return (
    <div className={styles.page}>
      <TopBar
        title="Categorias"
        subtitle="As secretarias da prefeitura, com as categorias, equipes e gestores de cada uma"
        subtitleShort="As secretarias da prefeitura."
      />
      <Tabs items={CATEGORY_TABS} />
      <div className={styles.area}>
        <div className={styles.list}>
          <p className={styles.state}>
            As secretarias desta prefeitura são escolhidas pela equipe Alô Cidadão, num catálogo
            comum a todas as prefeituras. Para incluir ou tirar uma, fale com o suporte do Alô
            Cidadão: <SupportLinks />.
          </p>
          {query.isError ? (
            <p className={styles.state} role="alert">
              {generalErrorMessage(query.error)}
            </p>
          ) : query.data ? (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.name}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}
