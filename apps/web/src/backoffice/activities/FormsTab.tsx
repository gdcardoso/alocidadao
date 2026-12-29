import { catalogNameKey, type FormSummary } from '@alocidadao/shared';
import { useDeferredValue, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { CardMeta } from '../../ui/CardMeta';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { RowMenu } from '../../ui/RowMenu';
import { useToast } from '../../ui/Toast';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { catalogErrorMessage } from './activity-errors';
import { activityCountLabel, fieldCountLabel } from './activity-labels';
import { useSaveForm, useForms } from './activity-queries';
import styles from './ActivitiesPage.module.css';
import { CatalogToolbar } from './CatalogToolbar';
import { DeleteItemDialog } from './DeleteItemDialog';

/** Linha de apoio do cartão do celular. */
function formCardMeta(row: FormSummary) {
  return (
    <CardMeta
      items={[
        row.fieldCount === 0 ? 'Sem campos extras' : fieldCountLabel(row.fieldCount),
        row.activityCount === 0 ? 'Nenhuma atividade' : activityCountLabel(row.activityCount),
        row.active ? null : (
          <Badge key="deleted" tone="muted">
            Excluído
          </Badge>
        ),
      ]}
    />
  );
}

/** Aba Formulários: nome e em quantas atividades está vinculado (RF-16). */
export function FormsTab({ isAdmin }: { isAdmin: boolean }) {
  const toast = useToast();
  const navigate = useNavigate();
  const [showDeleted, setShowDeleted] = useState(false);
  const query = useForms(showDeleted);
  const save = useSaveForm();
  const [search, setSearch] = useState('');
  const [deleting, setDeleting] = useState<FormSummary | null>(null);
  const searchKey = catalogNameKey(useDeferredValue(search));

  const items = query.data?.items ?? [];
  const rows = items.filter(
    (form) => searchKey === '' || catalogNameKey(form.name).includes(searchKey),
  );

  function restore(form: FormSummary) {
    save.mutate(
      { kind: 'update', id: form.id, body: { active: true } },
      {
        onSuccess: () => toast.show(`${form.name} restaurado.`),
        onError: (error) => toast.show(catalogErrorMessage(error, 'form').text),
      },
    );
  }

  const columns: DataTableColumn<FormSummary>[] = [
    {
      key: 'name',
      header: 'Formulário',
      width: 300,
      render: (row) => (
        <span className={styles.nameCell}>
          {row.active ? (
            <Link className={styles.rowLink} to={`/backoffice/formularios/${row.id}`}>
              {row.name}
            </Link>
          ) : (
            <span className={styles.deleted}>{row.name}</span>
          )}
          {row.isDefault ? (
            <Badge tone="subtle" size="sm">
              Padrão
            </Badge>
          ) : null}
        </span>
      ),
    },
    {
      key: 'fields',
      header: 'Campos extras',
      width: 130,
      secondary: true,
      cardHide: true,
      render: (row) => (row.fieldCount === 0 ? 'Nenhum' : row.fieldCount),
    },
    {
      key: 'activities',
      header: 'Atividades',
      width: 130,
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
            render: (row: FormSummary) =>
              row.active ? (
                <Badge tone="success">Ativo</Badge>
              ) : (
                <Badge tone="muted">Excluído</Badge>
              ),
          } satisfies DataTableColumn<FormSummary>,
        ]
      : []),
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            width: 60,
            stickyEnd: true,
            render: (row: FormSummary) => (
              <RowMenu
                label={row.name}
                items={
                  row.active
                    ? [
                        {
                          label: 'Editar',
                          onSelect: () => navigate(`/backoffice/formularios/${row.id}`),
                        },
                        // O Formulário padrão sempre existe (RF-16).
                        ...(row.isDefault
                          ? []
                          : [
                              {
                                label: 'Excluir',
                                tone: 'danger' as const,
                                onSelect: () => setDeleting(row),
                              },
                            ]),
                      ]
                    : [{ label: 'Restaurar', onSelect: () => restore(row) }]
                }
              />
            ),
          } satisfies DataTableColumn<FormSummary>,
        ]
      : []),
  ];

  return (
    <>
      <CatalogToolbar
        searchLabel="Buscar formulário"
        search={search}
        onSearch={setSearch}
        showDeleted={showDeleted}
        onShowDeleted={setShowDeleted}
      />

      {query.isError ? (
        <div role="alert" className={sharedTabStyles.error}>
          <span>Não foi possível carregar os formulários.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        rows.length === 0 ? (
          <div className={`${sharedTabStyles.state} ${styles.empty}`}>
            <p>
              {searchKey !== ''
                ? `Nenhum formulário com “${search.trim()}”.`
                : 'Nenhum formulário.'}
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
            cardMeta={formCardMeta}
          />
        )
      ) : (
        <p className={sharedTabStyles.state}>Carregando…</p>
      )}

      {deleting ? (
        <DeleteItemDialog
          kind="form"
          title={`Excluir o formulário “${deleting.name}”?`}
          effect={
            deleting.activityCount === 0
              ? 'O formulário sai do catálogo. Nenhuma atividade o usa. As solicitações antigas guardam uma cópia do que foi preenchido.'
              : `${activityCountLabel(deleting.activityCount)} ainda ${deleting.activityCount === 1 ? 'usa' : 'usam'} este formulário: troque o formulário delas antes de excluir.`
          }
          onConfirm={() =>
            save.mutateAsync({ kind: 'update', id: deleting.id, body: { active: false } })
          }
          onDone={() => {
            toast.show(`${deleting.name} excluído. Ele fica em “Mostrar excluídos”.`);
            setDeleting(null);
          }}
          onClose={() => setDeleting(null)}
        />
      ) : null}
    </>
  );
}
