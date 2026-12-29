import { catalogNameKey, ZONES, type Activity, type Zone } from '@alocidadao/shared';
import { useDeferredValue, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { FilterSelect } from '../../map/MapFilters';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { CardMeta } from '../../ui/CardMeta';
import { CategorySquare } from '../../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { RowMenu } from '../../ui/RowMenu';
import { useToast } from '../../ui/Toast';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { catalogErrorMessage } from './activity-errors';
import {
  problemCountLabel,
  requestCountLabel,
  tenantCountLabel,
  ZONE_SHORT,
} from './activity-labels';
import { useActivities, useActivityGroups, useSaveActivity } from './activity-queries';
import styles from './ActivitiesPage.module.css';
import { CatalogToolbar } from './CatalogToolbar';
import { DeleteItemDialog } from './DeleteItemDialog';

const ALL = '';

export function ZoneBadges({ zones }: { zones: readonly Zone[] }) {
  return (
    <span className={styles.badges}>
      {ZONES.filter((zone) => zones.includes(zone)).map((zone) => (
        <Badge key={zone} tone={zone === 'urban' ? 'primary' : 'success'} size="sm">
          {ZONE_SHORT[zone]}
        </Badge>
      ))}
    </span>
  );
}

function deleteEffect(activity: Activity): string {
  if (activity.releasedTenantCount === 0) {
    return 'A atividade sai do catálogo. Nenhuma prefeitura a liberou ainda.';
  }
  const open =
    activity.openRequestCount > 0 ? `, com ${requestCountLabel(activity.openRequestCount)}` : '';
  return `A atividade sai do app em todas as prefeituras: está liberada em ${tenantCountLabel(activity.releasedTenantCount)}${open}. As solicitações já abertas continuam no painel, com o nome dela.`;
}

/** Linha de apoio do cartão do celular. */
function activityCardMeta(row: Activity) {
  return (
    <CardMeta
      items={[
        row.groupName,
        row.zones.map((value) => ZONE_SHORT[value]).join(' e '),
        problemCountLabel(row.problems.length),
        row.active ? null : (
          <Badge key="deleted" tone="muted">
            Excluída
          </Badge>
        ),
      ]}
    />
  );
}

/** Aba Atividades: o catálogo global, com busca e filtros por zona e categoria interna. */
export function ActivitiesListTab({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [showDeleted, setShowDeleted] = useState(false);
  const query = useActivities(showDeleted);
  const groups = useActivityGroups();
  const save = useSaveActivity();
  const [search, setSearch] = useState('');
  const [zone, setZone] = useState<Zone | typeof ALL>(ALL);
  const [groupId, setGroupId] = useState(ALL);
  const [deleting, setDeleting] = useState<Activity | null>(null);
  const searchKey = catalogNameKey(useDeferredValue(search));

  const items = query.data?.items ?? [];
  const rows = items.filter(
    (activity) =>
      (zone === ALL || activity.zones.includes(zone)) &&
      (groupId === ALL || activity.groupId === groupId) &&
      (searchKey === '' || catalogNameKey(activity.name).includes(searchKey)),
  );
  const filtered = zone !== ALL || groupId !== ALL || searchKey !== '';
  const groupOptions = groups.data?.items ?? [];

  function restore(activity: Activity) {
    save.mutate(
      { kind: 'update', id: activity.id, body: { active: true } },
      {
        onSuccess: () => toast.show(`${activity.name} restaurada no catálogo.`),
        onError: (error) => toast.show(catalogErrorMessage(error, 'activity').text),
      },
    );
  }

  const columns: DataTableColumn<Activity>[] = [
    {
      key: 'name',
      header: 'Atividade',
      width: 300,
      render: (row) => (
        <span className={styles.nameCell}>
          <CategorySquare icon={row.icon} iconGroup={row.iconGroup} size={32} />
          <span className={styles.nameText}>
            {row.active ? (
              <Link className={styles.rowLink} to={`/backoffice/atividades/${row.id}`}>
                {row.name}
              </Link>
            ) : (
              <span className={styles.deleted}>{row.name}</span>
            )}
            {row.mode === 'link_only' ? <span className={styles.usedIn}>Só link</span> : null}
          </span>
        </span>
      ),
    },
    {
      key: 'group',
      header: 'Categoria interna',
      width: 180,
      cardHide: true,
      render: (row) =>
        row.groupName ?? <span className={sharedTabStyles.muted}>Sem categoria</span>,
    },
    {
      key: 'zone',
      header: 'Zona',
      width: 130,
      cardHide: true,
      render: (row) => <ZoneBadges zones={row.zones} />,
    },
    {
      key: 'problems',
      header: 'Problemas',
      width: 100,
      secondary: true,
      cardHide: true,
      render: (row) => (
        <span title={row.problems.map((problem) => problem.name).join(', ')}>
          {row.problems.length}
          {row.allowOther ? ' + Outro' : ''}
        </span>
      ),
    },
    {
      key: 'form',
      header: 'Formulário',
      width: 170,
      secondary: true,
      cardHide: true,
      render: (row) => row.formName,
    },
    {
      key: 'tenants',
      header: 'Liberada em',
      width: 120,
      cardHide: true,
      render: (row) =>
        row.releasedTenantCount === 0 ? (
          <span className={sharedTabStyles.muted}>Nenhuma</span>
        ) : (
          tenantCountLabel(row.releasedTenantCount)
        ),
    },
    ...(showDeleted
      ? [
          {
            key: 'situation',
            header: 'Situação',
            width: 110,
            cardHide: true,
            render: (row: Activity) =>
              row.active ? (
                <Badge tone="success">Ativa</Badge>
              ) : (
                <Badge tone="muted">Excluída</Badge>
              ),
          } satisfies DataTableColumn<Activity>,
        ]
      : []),
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            width: 60,
            stickyEnd: true,
            render: (row: Activity) => (
              <RowMenu
                label={row.name}
                items={
                  row.active
                    ? [
                        {
                          label: 'Editar',
                          onSelect: () => navigate(`/backoffice/atividades/${row.id}`),
                        },
                        {
                          label: 'Excluir',
                          tone: 'danger' as const,
                          onSelect: () => setDeleting(row),
                        },
                      ]
                    : [{ label: 'Restaurar', onSelect: () => restore(row) }]
                }
              />
            ),
          } satisfies DataTableColumn<Activity>,
        ]
      : []),
  ];

  return (
    <>
      <CatalogToolbar
        searchLabel="Buscar atividade"
        search={search}
        onSearch={setSearch}
        showDeleted={showDeleted}
        onShowDeleted={setShowDeleted}
      >
        <FilterSelect
          name="Zona"
          valueLabel={zone === ALL ? 'todas' : ZONE_SHORT[zone]}
          value={zone}
          options={[
            { value: ALL, label: 'todas' },
            ...ZONES.map((value) => ({ value, label: ZONE_SHORT[value] })),
          ]}
          onChange={(value) => setZone(value as Zone | typeof ALL)}
        />
        <FilterSelect
          name="Categoria"
          valueLabel={groupOptions.find((group) => group.id === groupId)?.name ?? 'todas'}
          value={groupId}
          options={[
            { value: ALL, label: 'todas' },
            ...groupOptions.map((group) => ({ value: group.id, label: group.name })),
          ]}
          onChange={setGroupId}
        />
      </CatalogToolbar>

      {query.isError ? (
        <div role="alert" className={sharedTabStyles.error}>
          <span>Não foi possível carregar as atividades.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        rows.length === 0 ? (
          <div className={`${sharedTabStyles.state} ${styles.empty}`}>
            <p>
              {filtered ? 'Nenhuma atividade com estes filtros.' : 'Nenhuma atividade no catálogo.'}
            </p>
            {filtered ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setZone(ALL);
                  setGroupId(ALL);
                }}
              >
                Limpar filtros
              </Button>
            ) : null}
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowLabel={(row) => row.name}
            cardMeta={activityCardMeta}
          />
        )
      ) : (
        <p className={sharedTabStyles.state}>Carregando…</p>
      )}

      {deleting ? (
        <DeleteItemDialog
          kind="activity"
          title={`Excluir a atividade “${deleting.name}”?`}
          effect={deleteEffect(deleting)}
          onConfirm={() =>
            save.mutateAsync({ kind: 'update', id: deleting.id, body: { active: false } })
          }
          onDone={() => {
            toast.show(`${deleting.name} excluída. Ela fica em “Mostrar excluídos”.`);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </>
  );
}
