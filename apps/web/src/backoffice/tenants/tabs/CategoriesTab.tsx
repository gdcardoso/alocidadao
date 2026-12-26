import type { CategoryRow } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { api } from '../../../api';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { CardMeta } from '../../../ui/CardMeta';
import { ConfirmDialog } from '../../../ui/ConfirmDialog';
import { CategorySquare } from '../../../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import type { ReadOnlyTabProps } from '../tenant-tabs';
import { CategoryQuestionsDialog } from './CategoryQuestionsDialog';
import styles from './ReadOnlyTab.module.css';

/** Aba Categorias da P3: consulta categorias e permite ao platform_admin vincular o workflow. */
/** Cartão do celular: "Obras · raio de 30 m", e o selo quando a categoria está fora do app. */
function categoryCardMeta(row: CategoryRow) {
  return (
    <CardMeta
      items={[
        row.departmentName,
        `raio de ${row.clusterRadiusM} m`,
        row.active ? null : (
          <Badge key="off" tone="muted">
            Fora do app
          </Badge>
        ),
      ]}
    />
  );
}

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
  // Trocar o fluxo muda a configuração da cidade: passa por confirmação com o efeito.
  const [pending, setPending] = useState<{ row: CategoryRow; workflowId: string | null } | null>(
    null,
  );
  // Perguntas da abertura (#11): só o Admin edita.
  const [editingQuestions, setEditingQuestions] = useState<CategoryRow | null>(null);
  const workflowLabel = (workflowId: string | null) =>
    workflowId === null
      ? 'o fluxo padrão'
      : (publishedWorkflows.find((wf) => wf.id === workflowId)?.name ?? 'o fluxo escolhido');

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
      setPending(null);
      toast.show(`${updated.name} passa a seguir ${workflowLabel(updated.workflowId)}.`);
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
          <span className={`${styles.title} ${row.active ? '' : styles.off}`}>{row.name}</span>
        </span>
      ),
    },
    {
      key: 'department',
      header: 'Secretaria',
      cardHide: true,
      width: 180,
      render: (r) => r.departmentName,
    },
    {
      key: 'workflow',
      header: 'Workflow',
      width: 220,
      render: (row) =>
        isAdmin ? (
          <select
            aria-label={`Workflow de ${row.name}`}
            className={`${fields.select} ${styles.compactSelect}`}
            value={row.workflowId ?? ''}
            disabled={assignWorkflow.isPending}
            onChange={(event) => setPending({ row, workflowId: event.target.value || null })}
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
      key: 'questions',
      header: 'Perguntas',
      width: 150,
      render: (row) => {
        const count = row.questions.length;
        const label = count === 0 ? 'Nenhuma' : count === 1 ? '1 pergunta' : `${count} perguntas`;
        return isAdmin ? (
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Perguntas de ${row.name}: ${label}. Editar`}
            onClick={() => setEditingQuestions(row)}
          >
            {label}
          </Button>
        ) : (
          <span>{label}</span>
        );
      },
    },
    {
      key: 'radius',
      header: 'Raio',
      width: 90,
      cardHide: true,
      render: (r) => `${r.clusterRadiusM} m`,
    },
    {
      key: 'active',
      header: 'No app',
      cardHide: true,
      width: 80,
      render: (r) => (r.active ? 'Sim' : 'Não'),
    },
  ];

  const rows = categoriesQuery.data?.items ?? [];

  return (
    <div className={styles.column}>
      <div className={styles.header}>
        <p className={styles.hint}>
          Categorias que o cidadão vê no app. O workflow e as perguntas da abertura são definidos
          pela equipe Alô Cidadão.
        </p>
        {tenant.status !== 'suspended' ? (
          <Button variant="secondary" size="sm" onClick={() => onOpenPanel('/categorias')}>
            Abrir Categorias no painel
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
            cardMeta={categoryCardMeta}
          />
        )
      ) : null}

      {editingQuestions ? (
        <CategoryQuestionsDialog
          tenantId={tenant.id}
          category={editingQuestions}
          onSaved={async (updated) => {
            await queryClient.invalidateQueries({
              queryKey: ['backoffice', 'tenant', tenant.id, 'categories'],
            });
            setEditingQuestions(null);
            toast.show(`Perguntas de ${updated.name} salvas.`);
          }}
          onClose={() => setEditingQuestions(null)}
        />
      ) : null}

      {pending ? (
        <ConfirmDialog
          title={`Trocar o fluxo de ${pending.row.name}?`}
          text={`As novas ocorrências de ${pending.row.name} passam a seguir ${workflowLabel(
            pending.workflowId,
          )}. As que já estão abertas continuam no fluxo em que estão.`}
          confirmLabel="Trocar fluxo"
          tone="primary"
          pending={assignWorkflow.isPending}
          onConfirm={() =>
            assignWorkflow.mutate({
              categoryId: pending.row.id,
              workflowId: pending.workflowId,
            })
          }
          onClose={() => setPending(null)}
        />
      ) : null}
    </div>
  );
}
