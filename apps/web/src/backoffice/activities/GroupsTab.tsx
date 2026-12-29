import { catalogNameKey, ICON_GROUP_LABELS, type ActivityGroup } from '@alocidadao/shared';
import { useDeferredValue, useState } from 'react';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { CardMeta } from '../../ui/CardMeta';
import { CategorySquare } from '../../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { RowMenu } from '../../ui/RowMenu';
import { useToast } from '../../ui/Toast';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { catalogErrorMessage } from './activity-errors';
import { activityCountLabel } from './activity-labels';
import { useActivityGroups, useSaveGroup } from './activity-queries';
import styles from './ActivitiesPage.module.css';
import { CatalogToolbar } from './CatalogToolbar';
import { DeleteItemDialog } from './DeleteItemDialog';
import { GroupDialog } from './GroupDialog';

/** Linha de apoio do cartão do celular. */
function groupCardMeta(row: ActivityGroup) {
  return (
    <CardMeta
      items={[
        row.activityCount === 0 ? 'Nenhuma atividade' : activityCountLabel(row.activityCount),
        row.active ? null : (
          <Badge key="deleted" tone="muted">
            Excluída
          </Badge>
        ),
      ]}
    />
  );
}

export interface GroupsTabProps {
  isAdmin: boolean;
  creating: boolean;
  onCloseCreate: () => void;
}

/** Aba Categorias internas: lista simples, com o número de atividades em cada uma (RF-01). */
export function GroupsTab({ isAdmin, creating, onCloseCreate }: GroupsTabProps) {
  const toast = useToast();
  const [showDeleted, setShowDeleted] = useState(false);
  const query = useActivityGroups(showDeleted);
  const save = useSaveGroup();
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<ActivityGroup | null>(null);
  const [deleting, setDeleting] = useState<ActivityGroup | null>(null);
  const searchKey = catalogNameKey(useDeferredValue(search));

  const items = query.data?.items ?? [];
  const rows = items.filter(
    (group) => searchKey === '' || catalogNameKey(group.name).includes(searchKey),
  );

  function restore(group: ActivityGroup) {
    save.mutate(
      { kind: 'update', id: group.id, body: { active: true } },
      {
        onSuccess: () => toast.show(`${group.name} restaurada.`),
        onError: (error) => toast.show(catalogErrorMessage(error, 'group').text),
      },
    );
  }

  const columns: DataTableColumn<ActivityGroup>[] = [
    {
      key: 'name',
      header: 'Categoria interna',
      width: 320,
      render: (row) => (
        <span className={styles.nameCell}>
          <CategorySquare icon="circle-ellipsis" iconGroup={row.iconGroup} size={32} />
          <span className={styles.nameText}>
            <strong className={row.active ? '' : styles.deleted}>{row.name}</strong>
            <span className={styles.usedIn}>{ICON_GROUP_LABELS[row.iconGroup]}</span>
          </span>
        </span>
      ),
    },
    {
      key: 'activities',
      header: 'Atividades',
      width: 140,
      cardHide: true,
      render: (row) =>
        row.activityCount === 0 ? (
          <span className={sharedTabStyles.muted}>Nenhuma</span>
        ) : (
          activityCountLabel(row.activityCount)
        ),
    },
    ...(showDeleted
      ? [
          {
            key: 'situation',
            header: 'Situação',
            width: 110,
            cardHide: true,
            render: (row: ActivityGroup) =>
              row.active ? (
                <Badge tone="success">Ativa</Badge>
              ) : (
                <Badge tone="muted">Excluída</Badge>
              ),
          } satisfies DataTableColumn<ActivityGroup>,
        ]
      : []),
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            width: 60,
            stickyEnd: true,
            render: (row: ActivityGroup) => (
              <RowMenu
                label={row.name}
                items={
                  row.active
                    ? [
                        { label: 'Editar', onSelect: () => setEditing(row) },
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
          } satisfies DataTableColumn<ActivityGroup>,
        ]
      : []),
  ];

  return (
    <>
      <CatalogToolbar
        searchLabel="Buscar categoria"
        search={search}
        onSearch={setSearch}
        showDeleted={showDeleted}
        onShowDeleted={setShowDeleted}
      />
      <p className={sharedTabStyles.hint}>
        Só agrupam e filtram as atividades aqui no portal. O cidadão e a prefeitura não as veem.
      </p>

      {query.isError ? (
        <div role="alert" className={sharedTabStyles.error}>
          <span>Não foi possível carregar as categorias internas.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        rows.length === 0 ? (
          <div className={`${sharedTabStyles.state} ${styles.empty}`}>
            <p>
              {searchKey !== ''
                ? `Nenhuma categoria com “${search.trim()}”.`
                : 'Nenhuma categoria interna.'}
            </p>
            {searchKey !== '' ? (
              <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                Limpar busca
              </Button>
            ) : null}
          </div>
        ) : (
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(row) => row.id}
            rowLabel={(row) => row.name}
            cardMeta={groupCardMeta}
          />
        )
      ) : (
        <p className={sharedTabStyles.state}>Carregando…</p>
      )}

      {creating ? <GroupDialog onClose={onCloseCreate} /> : null}
      {editing ? <GroupDialog group={editing} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <DeleteItemDialog
          kind="group"
          title={`Excluir a categoria “${deleting.name}”?`}
          effect={
            deleting.activityCount === 0
              ? 'A categoria sai da lista. Nenhuma atividade está nela.'
              : `${activityCountLabel(deleting.activityCount)} ainda ${deleting.activityCount === 1 ? 'está' : 'estão'} nesta categoria: mude a categoria delas antes de excluir.`
          }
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
