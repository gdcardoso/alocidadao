import type { CategoryRow } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { CategorySquare } from '../../../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import { useToast } from '../../../ui/Toast';
import type { ReadOnlyTabProps } from '../tenant-tabs';
import styles from './ReadOnlyTab.module.css';

/** Aba Categorias da P3: consulta categorias e permite ao platform_admin vincular o workflow. */
export function CategoriesTab({ tenant, isAdmin, onOpenPanel }: ReadOnlyTabProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();

  const categoriesQuery = useQuery({
    queryKey: ['backoffice', 'tenant', tenant.id, 'categories'],
    queryFn: () => session.withAuth(() => api.backofficeTenantCategories(tenant.id)),
  });

  const workflowsQuery = useQuery({
    queryKey: ['backoffice', 'workflows', tenant.id],
    queryFn: () => session.withAuth(() => api.backofficeTenantWorkflows(tenant.id)),
  });

  const publishedWorkflows = (workflowsQuery.data?.items ?? []).filter(
    (wf) => wf.publishedVersionNumber !== null,
  );

  const assignWorkflow = useMutation({
    mutationFn: ({ categoryId, workflowId }: { categoryId: string; workflowId: string | null }) =>
      session.withAuth(() =>
        api.backofficeSetCategoryWorkflow(tenant.id, categoryId, { workflowId }),
      ),
    onSuccess: async (updated) => {
      await Promise.all([
        queryClient.invalidateQueries({
          queryKey: ['backoffice', 'tenant', tenant.id, 'categories'],
        }),
        queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenant.id] }),
      ]);
      toast.show(`Workflow de ${updated.name} atualizado.`);
    },
    onError: (error) => toast.show(generalErrorMessage(error)),
  });

  const columns: DataTableColumn<CategoryRow>[] = [
    {
      key: 'name',
      header: 'Categoria',
      width: 240,
      render: (row) => (
        <span className={styles.cell}>
          <CategorySquare icon={row.icon ?? ''} iconGroup={row.iconGroup} size={32} />
          <span className={row.active ? '' : styles.off}>{row.name}</span>
        </span>
      ),
    },
    { key: 'department', header: 'Posto / setor', width: 180, render: (r) => r.departmentName },
    {
      key: 'workflow',
      header: 'Workflow',
      width: 220,
      render: (row) =>
        isAdmin ? (
          <select
            aria-label={`Workflow de ${row.name}`}
            value={row.workflowId ?? ''}
            disabled={assignWorkflow.isPending}
            style={{
              height: 32,
              padding: '0 8px',
              borderRadius: 6,
              border: '1px solid var(--border-input)',
              background: 'var(--surface)',
              color: 'var(--text-primary)',
              fontSize: 13,
              maxWidth: '100%',
            }}
            onChange={(event) =>
              assignWorkflow.mutate({
                categoryId: row.id,
                workflowId: event.target.value || null,
              })
            }
          >
            <option value="">Fluxo padrão (herdado)</option>
            {publishedWorkflows
              .filter((wf) => !wf.isDefault)
              .map((wf) => (
                <option key={wf.id} value={wf.id}>
                  {wf.name} (v{wf.publishedVersionNumber})
                </option>
              ))}
          </select>
        ) : (
          <span>{row.workflowName ?? 'Fluxo padrão'}</span>
        ),
    },
    {
      key: 'deadline',
      header: 'Prazo padrão',
      width: 110,
      render: (r) => `${r.defaultDeadlineDays} ${r.defaultDeadlineDays === 1 ? 'dia' : 'dias'}`,
    },
    {
      key: 'radius',
      header: 'Raio',
      width: 90,
      render: (r) => `${r.clusterRadiusM} m`,
    },
    { key: 'active', header: 'No app', width: 80, render: (r) => (r.active ? 'Sim' : 'Não') },
  ];

  const rows = categoriesQuery.data?.items ?? [];

  return (
    <div className={styles.column}>
      <div className={styles.header}>
        <p className={styles.hint}>
          Categorias que o cidadão vê no app. O vínculo de workflow é definido pela equipe Alô
          Cidadão.
        </p>
        {tenant.status !== 'suspended' ? (
          <Button variant="secondary" size="sm" onClick={() => onOpenPanel('/categorias')}>
            Abrir no painel
          </Button>
        ) : null}
      </div>

      {categoriesQuery.isError ? (
        <div role="alert" className={styles.error}>
          <span>Não foi possível carregar as categorias.</span>
          <Button variant="secondary" size="sm" onClick={() => void categoriesQuery.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : categoriesQuery.data ? (
        rows.length === 0 ? (
          <p className={styles.state}>Nenhuma categoria cadastrada.</p>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowLabel={(row) => row.name}
          />
        )
      ) : null}
    </div>
  );
}
