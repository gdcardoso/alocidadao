import type { CategoryRow } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { Radius } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../../../api';
import { useSession } from '../../../session/SessionProvider';
import { Button } from '../../../ui/Button';
import { CardMeta } from '../../../ui/CardMeta';
import { CategorySquare } from '../../../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import cardStyles from '../NewTenantPage.module.css';
import type { TenantTabProps } from '../tenant-tabs';
import { ClusterRadiusDialog } from './ClusterRadiusDialog';
import { NeighborhoodsSection } from './NeighborhoodsSection';
import styles from './ReadOnlyTab.module.css';

/**
 * Aba Parâmetros da P3: configurações da prefeitura que a equipe Alô Cidadão define e o painel só
 * mostra. Hoje, o raio de duplicidade de cada categoria (#12); o Admin edita, o suporte consulta.
 */
/** Cartão do celular: "Obras · 30 m"; o Editar fica à direita. */
function parameterCardMeta(row: CategoryRow) {
  return <CardMeta items={[row.departmentName, `${row.clusterRadiusM} m`]} />;
}

export function ParametersTab({ tenant, isAdmin }: TenantTabProps) {
  const { session } = useSession();
  const [editing, setEditing] = useState<CategoryRow | null>(null);
  const titleId = useId();

  // Mesma consulta da aba Categorias: salvar aqui atualiza as duas.
  const categoriesQuery = useQuery({
    queryKey: ['backoffice', 'tenant', tenant.id, 'categories'],
    queryFn: () => session.withAuth(() => api.backofficeTenantCategories(tenant.id)),
  });
  const rows = categoriesQuery.data?.items ?? [];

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
      key: 'radius',
      header: 'Raio',
      width: 100,
      cardHide: true,
      render: (r) => `${r.clusterRadiusM} m`,
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: 'Ações',
            width: 120,
            stickyEnd: true,
            render: (row: CategoryRow) => (
              <Button
                variant="secondary"
                size="sm"
                aria-label={`Editar o raio de ${row.name}`}
                onClick={() => setEditing(row)}
              >
                Editar
              </Button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div className={styles.column}>
      <section className={cardStyles.card} aria-labelledby={titleId}>
        <h2 id={titleId} className={cardStyles.cardTitle}>
          <Radius size={18} aria-hidden />
          Raio de duplicidade
        </h2>
        <p className={styles.hint}>
          Um relato novo a até esta distância de uma ocorrência aberta da mesma categoria aparece
          como possível duplicata, no app do cidadão e na triagem. O gestor decide cada junção.
          {isAdmin ? '' : ' Só o Admin da equipe Alô Cidadão altera.'}
        </p>

        {categoriesQuery.isError ? (
          <div role="alert" className={styles.error}>
            <span>Não foi possível carregar as categorias.</span>
            <Button variant="secondary" size="sm" onClick={() => void categoriesQuery.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : categoriesQuery.data ? (
          rows.length === 0 ? (
            <p className={styles.state}>
              Nenhuma categoria cadastrada. O raio aparece aqui quando a prefeitura tiver
              categorias.
            </p>
          ) : (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.name}
              cardMeta={parameterCardMeta}
            />
          )
        ) : (
          <p className={styles.state} role="status">
            Carregando categorias…
          </p>
        )}
      </section>

      <NeighborhoodsSection tenant={tenant} isAdmin={isAdmin} />

      {editing ? (
        <ClusterRadiusDialog
          tenantId={tenant.id}
          category={editing}
          onClose={() => setEditing(null)}
        />
      ) : null}
    </div>
  );
}
