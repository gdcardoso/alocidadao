import type { TenantActivity } from '@alocidadao/shared';
import { Link2Off, Plus } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { CardMeta } from '../../../ui/CardMeta';
import { CategorySquare } from '../../../ui/CategorySquare';
import { ConfirmDialog } from '../../../ui/ConfirmDialog';
import { DataTable, type DataTableColumn } from '../../../ui/DataTable';
import { RowMenu } from '../../../ui/RowMenu';
import { useToast } from '../../../ui/Toast';
import { requestCountLabel } from '../../activities/activity-labels';
import { ZoneBadges } from '../../activities/ActivitiesListTab';
import { tabSearch, type ReadOnlyTabProps } from '../tenant-tabs';
import { EditReleaseDialog } from './EditReleaseDialog';
import styles from './ReadOnlyTab.module.css';
import { ReleaseActivitiesDialog } from './ReleaseActivitiesDialog';
import {
  tenantActivityErrorMessage,
  useTenantActivities,
  useUpdateTenantActivity,
} from './tenant-activities';

const deadlineText = (days: number) => (days === 1 ? '1 dia' : `${days} dias`);

/** O alerta do link sem URL, em texto e ícone (a cor não fica sozinha). */
function MissingLinkBadge({ release }: { release: TenantActivity }) {
  if (release.missingLinks.length === 0) return null;
  const all = release.missingLinks.length === release.links.length;
  return (
    <Badge tone="warning" size="sm" icon={<Link2Off aria-hidden="true" />}>
      {release.mode === 'link_only' && all ? 'Sem URL: fora do app' : 'Link sem URL'}
    </Badge>
  );
}

/** Cartão do celular: secretaria, prazo e os selos. */
function releaseCardMeta(row: TenantActivity) {
  return (
    <CardMeta
      items={[
        row.departmentName,
        deadlineText(row.deadlineDays),
        row.missingLinks.length > 0 ? <MissingLinkBadge key="link" release={row} /> : null,
        row.active ? null : (
          <Badge key="off" tone="muted">
            Retirada
          </Badge>
        ),
      ]}
    />
  );
}

/**
 * Aba Atividades da P3 (RF-22 a RF-25): as atividades liberadas para a prefeitura, com a
 * secretaria, o prazo, o workflow e os links só desta cidade. O Admin libera em lote, ajusta e
 * retira; o suporte só consulta.
 */
export function ActivitiesTab({ tenant, isAdmin, onOpenPanel }: ReadOnlyTabProps) {
  const toast = useToast();
  const query = useTenantActivities(tenant.id);
  const update = useUpdateTenantActivity(tenant.id);
  const [showRetired, setShowRetired] = useState(false);
  const [releasing, setReleasing] = useState(false);
  const [editing, setEditing] = useState<TenantActivity | null>(null);
  const [retiring, setRetiring] = useState<TenantActivity | null>(null);

  const data = query.data;
  const all = data?.items ?? [];
  // Ativas por nome e as retiradas no fim, como nas outras abas.
  const rows = all
    .filter((row) => showRetired || row.active)
    .toSorted(
      (a, b) => Number(b.active) - Number(a.active) || a.name.localeCompare(b.name, 'pt-BR'),
    );
  const retiredCount = all.filter((row) => !row.active).length;
  const noDepartments = data !== undefined && data.departments.length === 0;

  function setActive(row: TenantActivity, active: boolean) {
    update.mutate(
      { categoryId: row.categoryId, body: { active } },
      {
        onSuccess: () => {
          toast.show(active ? `${row.name} voltou para o app.` : `${row.name} saiu do app.`);
          setRetiring(null);
        },
        onError: (error) => toast.show(tenantActivityErrorMessage(error, data)),
      },
    );
  }

  const columns: DataTableColumn<TenantActivity>[] = [
    {
      key: 'name',
      header: 'Atividade',
      width: 260,
      render: (row) => (
        <span className={styles.cell}>
          <CategorySquare icon={row.icon} iconGroup={row.iconGroup} size={32} />
          <span className={`${styles.title} ${row.active ? '' : styles.off}`}>{row.name}</span>
        </span>
      ),
    },
    {
      key: 'zone',
      header: 'Zona',
      width: 130,
      cardHide: true,
      render: (row) => <ZoneBadges zones={row.zones} />,
    },
    {
      key: 'department',
      header: 'Secretaria',
      width: 180,
      cardHide: true,
      render: (row) => row.departmentName,
    },
    {
      key: 'deadline',
      header: 'Prazo',
      width: 90,
      cardHide: true,
      render: (row) => deadlineText(row.deadlineDays),
    },
    {
      key: 'workflow',
      header: 'Workflow',
      width: 180,
      secondary: true,
      cardHide: true,
      render: (row) => row.workflowName ?? <span className={styles.muted}>Padrão</span>,
    },
    {
      key: 'alert',
      header: 'Situação',
      width: 170,
      cardHide: true,
      render: (row) =>
        row.active ? (
          <MissingLinkBadge release={row} />
        ) : (
          <Badge tone="muted" size="sm">
            {row.activityActive ? 'Retirada' : 'Excluída do catálogo'}
          </Badge>
        ),
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            width: 60,
            stickyEnd: true,
            render: (row: TenantActivity) => (
              <RowMenu
                label={row.name}
                items={
                  row.active
                    ? [
                        { label: 'Editar', onSelect: () => setEditing(row) },
                        {
                          label: 'Retirar do app',
                          tone: 'danger' as const,
                          onSelect: () => setRetiring(row),
                        },
                      ]
                    : row.activityActive
                      ? [{ label: 'Voltar para o app', onSelect: () => setActive(row, true) }]
                      : []
                }
              />
            ),
          } satisfies DataTableColumn<TenantActivity>,
        ]
      : []),
  ];

  return (
    <div className={styles.column}>
      <div className={styles.header}>
        <p className={styles.hint}>
          Atividades que o cidadão desta prefeitura vê no app. O catálogo (problemas e formulário) é
          o mesmo de todas as prefeituras; aqui ficam a secretaria, o prazo, o workflow e os links
          desta cidade.
        </p>
        <div className={styles.actions}>
          {tenant.status !== 'suspended' ? (
            <Button variant="secondary" size="sm" onClick={() => onOpenPanel('/categorias')}>
              Abrir no painel
            </Button>
          ) : null}
          {isAdmin && data ? (
            <Button
              size="sm"
              icon={<Plus size={15} aria-hidden="true" />}
              onClick={() => setReleasing(true)}
            >
              Liberar atividades
            </Button>
          ) : null}
        </div>
      </div>

      {noDepartments ? (
        <div role="note" className={styles.error}>
          <span>
            Nenhuma secretaria ligada: as atividades só podem ser liberadas depois de ligar ao menos
            uma.
          </span>
          <Link to={tabSearch('stations')}>Ir para Secretarias</Link>
        </div>
      ) : null}

      {retiredCount > 0 ? (
        <label className={styles.hint} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <input
            type="checkbox"
            checked={showRetired}
            onChange={(event) => setShowRetired(event.target.checked)}
          />
          Mostrar retiradas ({retiredCount})
        </label>
      ) : null}

      {query.isError ? (
        <div role="alert" className={styles.error}>
          <span>Não foi possível carregar as atividades.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : data ? (
        rows.length === 0 ? (
          <p className={styles.state}>
            Nenhuma atividade liberada. Uma prefeitura nova começa sem nenhuma: a liberação segue o
            contrato.
          </p>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.categoryId}
            rowLabel={(row) => row.name}
            cardMeta={releaseCardMeta}
          />
        )
      ) : (
        <p className={styles.state}>Carregando…</p>
      )}

      {releasing && data ? (
        <ReleaseActivitiesDialog
          tenantId={tenant.id}
          data={data}
          onClose={() => setReleasing(false)}
        />
      ) : null}
      {editing && data ? (
        <EditReleaseDialog
          tenantId={tenant.id}
          release={editing}
          data={data}
          onClose={() => setEditing(null)}
        />
      ) : null}
      {retiring ? (
        <ConfirmDialog
          title={`Retirar ${retiring.name} do app?`}
          text={
            retiring.openRequestCount > 0
              ? `O cidadão deixa de ver a atividade nesta prefeitura. ${retiring.openRequestCount === 1 ? 'A solicitação aberta continua' : `As ${requestCountLabel(retiring.openRequestCount)} continuam`} até o fim, com a mesma secretaria, workflow e prazo.`
              : 'O cidadão deixa de ver a atividade nesta prefeitura. Dá para voltar depois, com os mesmos ajustes.'
          }
          confirmLabel="Retirar"
          tone="danger"
          pending={update.isPending}
          onConfirm={() => setActive(retiring, false)}
          onClose={() => setRetiring(null)}
        />
      ) : null}
    </div>
  );
}
