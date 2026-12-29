import type { CategoryRow } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { generalErrorMessage } from '../teams/team-errors';
import { CategorySquare } from '../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { Tabs } from '../ui/Tabs';
import { TopBar } from '../ui/TopBar';
import { categoriesKey } from './category-keys';
import { CATEGORY_TABS } from './category-tabs';
import styles from './Categories.module.css';

/**
 * W7 · Categorias (as atividades liberadas na prefeitura), só para leitura: a equipe Alô Cidadão libera,
 * desliga e configura cada uma no backoffice (RF-20).
 */
export function CategoriesPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();

  const query = useQuery({
    queryKey: categoriesKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelCategories(tenantId)),
  });
  const rows = (query.data?.items ?? []).toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR'));

  const columns: DataTableColumn<CategoryRow>[] = [
    {
      key: 'name',
      header: 'Atividade',
      width: 210,
      render: (row) => (
        <span className={styles.cell}>
          <CategorySquare icon={row.icon ?? ''} iconGroup={row.iconGroup} size={32} />
          <span className={`${styles.name} ${row.active ? '' : styles.off}`}>{row.name}</span>
        </span>
      ),
    },
    {
      key: 'department',
      header: 'Secretaria responsável',
      width: 160,
      render: (row) => row.departmentName,
    },
    {
      key: 'deadline',
      header: 'Prazo',
      width: 90,
      render: (row) =>
        row.defaultDeadlineDays === 1 ? '1 dia' : `${row.defaultDeadlineDays} dias`,
    },
    {
      key: 'workflow',
      header: 'Workflow',
      width: 160,
      render: (row) => row.effectiveWorkflowName ?? 'Nenhum',
    },
    {
      key: 'radius',
      header: 'Raio para juntar',
      width: 140,
      render: (row) => (row.clusterRadiusM > 0 ? `${row.clusterRadiusM} m` : 'Não junta'),
    },
    {
      key: 'active',
      header: 'No app',
      width: 90,
      render: (row) => (row.active ? 'Aparece' : 'Desligada'),
    },
  ];

  return (
    <div className={styles.page}>
      <TopBar
        title="Atividades"
        subtitle="O que o cidadão pode escolher ao fazer um relato. Quem libera e configura é a equipe Alô Cidadão."
        subtitleShort="O que o cidadão pode escolher."
      />
      <Tabs items={CATEGORY_TABS} />
      <div className={styles.area}>
        <div className={styles.list}>
          {query.isError ? (
            <p className={styles.state} role="alert">
              {generalErrorMessage(query.error)}
            </p>
          ) : null}
          {query.data ? (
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
