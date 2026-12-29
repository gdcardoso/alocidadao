import { catalogNameKey, type Problem } from '@alocidadao/shared';
import { useDeferredValue, useState } from 'react';
import { FilterSelect } from '../../map/MapFilters';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { CardMeta } from '../../ui/CardMeta';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { RiskBadge } from '../../ui/RiskBadge';
import { RowMenu } from '../../ui/RowMenu';
import { useToast } from '../../ui/Toast';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { catalogErrorMessage } from './activity-errors';
import { activityCountLabel } from './activity-labels';
import { useProblems, useSaveProblem } from './activity-queries';
import styles from './ActivitiesPage.module.css';
import { CatalogToolbar } from './CatalogToolbar';
import { DeleteItemDialog } from './DeleteItemDialog';
import { ProblemDialog } from './ProblemDialog';

const RISK_FILTERS = [
  { value: '', label: 'todos' },
  { value: 'yes', label: 'com risco' },
  { value: 'no', label: 'sem risco' },
] as const;

function usedInText(problem: Problem): string {
  const names = problem.activities.map((activity) => activity.name);
  if (names.length <= 2) return names.join(', ');
  return `${names.slice(0, 2).join(', ')} e mais ${names.length - 2}`;
}

/** Linha de apoio do cartão do celular. */
function problemCardMeta(row: Problem) {
  return (
    <CardMeta
      items={[
        row.risk ? <RiskBadge key="risk" size="sm" /> : null,
        row.activities.length === 0
          ? 'Nenhuma atividade'
          : activityCountLabel(row.activities.length),
        row.active ? null : (
          <Badge key="deleted" tone="muted">
            Excluído
          </Badge>
        ),
      ]}
    />
  );
}

export interface ProblemsTabProps {
  isAdmin: boolean;
  creating: boolean;
  onCloseCreate: () => void;
}

/** Aba Problemas: o catálogo de problemas específicos, com risco e "usado em" (RF-05). */
export function ProblemsTab({ isAdmin, creating, onCloseCreate }: ProblemsTabProps) {
  const toast = useToast();
  const [showDeleted, setShowDeleted] = useState(false);
  const query = useProblems(showDeleted);
  const save = useSaveProblem();
  const [search, setSearch] = useState('');
  const [risk, setRisk] = useState<(typeof RISK_FILTERS)[number]['value']>('');
  const [editing, setEditing] = useState<Problem | null>(null);
  const [deleting, setDeleting] = useState<Problem | null>(null);
  const searchKey = catalogNameKey(useDeferredValue(search));

  const items = query.data?.items ?? [];
  const rows = items.filter(
    (problem) =>
      (risk === '' || problem.risk === (risk === 'yes')) &&
      (searchKey === '' || catalogNameKey(problem.name).includes(searchKey)),
  );
  const filtered = risk !== '' || searchKey !== '';

  function restore(problem: Problem) {
    save.mutate(
      { kind: 'update', id: problem.id, body: { active: true } },
      {
        onSuccess: () => toast.show(`${problem.name} restaurado no catálogo.`),
        onError: (error) => toast.show(catalogErrorMessage(error, 'problem').text),
      },
    );
  }

  const columns: DataTableColumn<Problem>[] = [
    {
      key: 'name',
      header: 'Problema',
      width: 280,
      render: (row) => (
        <span className={styles.nameText}>
          <strong className={row.active ? '' : styles.deleted}>{row.name}</strong>
        </span>
      ),
    },
    {
      key: 'risk',
      header: 'Risco',
      width: 110,
      cardHide: true,
      // O risco em texto, não só na cor (WCAG): "Risco" ou "Não".
      render: (row) =>
        row.risk ? <RiskBadge size="sm" /> : <span className={sharedTabStyles.muted}>Não</span>,
    },
    {
      key: 'usedIn',
      header: 'Usado em',
      width: 320,
      cardHide: true,
      render: (row) =>
        row.activities.length === 0 ? (
          <span className={sharedTabStyles.muted}>Nenhuma atividade</span>
        ) : (
          <span title={row.activities.map((activity) => activity.name).join(', ')}>
            {usedInText(row)}
          </span>
        ),
    },
    ...(showDeleted
      ? [
          {
            key: 'situation',
            header: 'Situação',
            width: 110,
            cardHide: true,
            render: (row: Problem) =>
              row.active ? (
                <Badge tone="success">Ativo</Badge>
              ) : (
                <Badge tone="muted">Excluído</Badge>
              ),
          } satisfies DataTableColumn<Problem>,
        ]
      : []),
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
            width: 60,
            stickyEnd: true,
            render: (row: Problem) => (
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
          } satisfies DataTableColumn<Problem>,
        ]
      : []),
  ];

  return (
    <>
      <CatalogToolbar
        searchLabel="Buscar problema"
        search={search}
        onSearch={setSearch}
        showDeleted={showDeleted}
        onShowDeleted={setShowDeleted}
      >
        <FilterSelect
          name="Risco"
          valueLabel={RISK_FILTERS.find((option) => option.value === risk)!.label}
          value={risk}
          options={RISK_FILTERS}
          onChange={(value) => setRisk(value as typeof risk)}
        />
      </CatalogToolbar>

      {query.isError ? (
        <div role="alert" className={sharedTabStyles.error}>
          <span>Não foi possível carregar os problemas.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        rows.length === 0 ? (
          <div className={`${sharedTabStyles.state} ${styles.empty}`}>
            <p>
              {filtered ? 'Nenhum problema com estes filtros.' : 'Nenhum problema no catálogo.'}
            </p>
            {filtered ? (
              <Button
                variant="secondary"
                size="sm"
                onClick={() => {
                  setSearch('');
                  setRisk('');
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
            cardMeta={problemCardMeta}
          />
        )
      ) : (
        <p className={sharedTabStyles.state}>Carregando…</p>
      )}

      {creating ? <ProblemDialog onClose={onCloseCreate} /> : null}
      {editing ? <ProblemDialog problem={editing} onClose={() => setEditing(null)} /> : null}
      {deleting ? (
        <DeleteItemDialog
          kind="problem"
          title={`Excluir o problema “${deleting.name}”?`}
          effect={
            deleting.activities.length === 0
              ? 'O problema sai do catálogo. Nenhuma atividade o usa.'
              : 'O problema sai do select das atividades abaixo. As solicitações antigas continuam mostrando o nome dele.'
          }
          impact={{
            title: `Usado em ${activityCountLabel(deleting.activities.length)}`,
            names: deleting.activities.map((activity) => activity.name),
          }}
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
