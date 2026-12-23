import {
  DEPARTMENT_CATALOG_ORIGINS,
  type CatalogEntry,
  type DepartmentCatalogOrigin,
} from '@alocidadao/shared';
import { Plus } from 'lucide-react';
import { useState } from 'react';
import { FilterSelect } from '../../map/MapFilters';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { RowMenu } from '../../ui/RowMenu';
import { useToast } from '../../ui/Toast';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { useBackofficeContext } from '../use-backoffice-context';
import { catalogErrorMessage, isStaleCatalogRefusal } from './catalog-errors';
import { ORIGIN_LABELS, tenantCountLabel } from './catalog-labels';
import { useDepartmentCatalog, useSaveCatalogEntry } from './catalog-queries';
import { CatalogEntryDialog } from './CatalogEntryDialog';

const ALL = '';

type DialogState = { kind: 'create' } | { kind: 'edit'; entry: CatalogEntry };

/**
 * Página "Secretarias" do backoffice: o catálogo geral de onde saem as secretarias de cada
 * prefeitura. O suporte só vê; o Admin cria, edita, desativa e reativa. O filtro "Migração" serve
 * para revisar as entradas que vieram dos nomes antigos das prefeituras.
 */
export function DepartmentCatalogPage() {
  const context = useBackofficeContext();
  const isAdmin = context.data?.platformRole === 'admin';
  const toast = useToast();
  const query = useDepartmentCatalog();
  const toggle = useSaveCatalogEntry();
  const [origin, setOrigin] = useState<DepartmentCatalogOrigin | typeof ALL>(ALL);
  const [dialog, setDialog] = useState<DialogState | null>(null);

  const items = query.data?.items ?? [];
  const rows = origin === ALL ? items : items.filter((entry) => entry.origin === origin);

  function setActive(entry: CatalogEntry, active: boolean) {
    toggle.mutate(
      { kind: 'update', id: entry.id, body: { active } },
      {
        onSuccess: () =>
          toast.show(`${entry.name} ${active ? 'reativada' : 'desativada'} no catálogo.`),
        onError: (error) => {
          toast.show(catalogErrorMessage(error, entry).text);
          if (isStaleCatalogRefusal(error)) void query.refetch();
        },
      },
    );
  }

  const columns: DataTableColumn<CatalogEntry>[] = [
    {
      key: 'name',
      header: 'Secretaria',
      width: 300,
      render: (row) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
          <strong className={row.active ? '' : sharedTabStyles.off}>{row.name}</strong>
          {row.description ? (
            <span className={sharedTabStyles.muted} style={{ fontSize: 13 }}>
              {row.description}
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'tenants',
      header: 'Prefeituras',
      width: 120,
      render: (row) => (row.tenantCount === 0 ? 'Nenhuma' : tenantCountLabel(row.tenantCount)),
    },
    {
      key: 'origin',
      header: 'Origem',
      width: 160,
      secondary: true,
      render: (row) =>
        row.origin === 'migration' ? (
          <Badge tone="warning">{ORIGIN_LABELS[row.origin]}</Badge>
        ) : (
          ORIGIN_LABELS[row.origin]
        ),
    },
    {
      key: 'situation',
      header: 'Situação',
      width: 110,
      render: (row) =>
        row.active ? <Badge tone="success">Ativa</Badge> : <Badge tone="muted">Inativa</Badge>,
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '⋯',
            width: 60,
            stickyEnd: true,
            render: (row: CatalogEntry) => (
              <RowMenu
                label={row.name}
                items={[
                  { label: 'Editar', onSelect: () => setDialog({ kind: 'edit', entry: row }) },
                  row.active
                    ? {
                        label: 'Desativar',
                        tone: 'danger' as const,
                        onSelect: () => setActive(row, false),
                      }
                    : { label: 'Reativar', onSelect: () => setActive(row, true) },
                ]}
              />
            ),
          } satisfies DataTableColumn<CatalogEntry>,
        ]
      : []),
  ];

  return (
    <div style={{ padding: '24px 28px', display: 'flex', flexDirection: 'column', gap: 20 }}>
      <header className={sharedTabStyles.header}>
        <div>
          <h1 style={{ fontFamily: 'var(--font-heading)', fontSize: 22, fontWeight: 600 }}>
            Secretarias
          </h1>
          <p className={sharedTabStyles.hint}>
            Catálogo de onde saem as secretarias de cada prefeitura. O nome vale para todas as
            prefeituras que usam a secretaria.
            {isAdmin ? null : ' Só o Admin da equipe altera o catálogo.'}
          </p>
        </div>
        {isAdmin ? (
          <Button
            size="sm"
            icon={<Plus size={16} aria-hidden="true" />}
            onClick={() => setDialog({ kind: 'create' })}
          >
            Nova secretaria
          </Button>
        ) : null}
      </header>

      {query.isError ? (
        <div role="alert" className={sharedTabStyles.error}>
          <span>Não foi possível carregar o catálogo de secretarias.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        <>
          <div>
            <FilterSelect
              name="Origem"
              valueLabel={origin === ALL ? 'todas' : ORIGIN_LABELS[origin]}
              value={origin}
              options={[
                { value: ALL, label: 'todas' },
                ...DEPARTMENT_CATALOG_ORIGINS.map((value) => ({
                  value,
                  label: ORIGIN_LABELS[value],
                })),
              ]}
              onChange={(value) => setOrigin(value as DepartmentCatalogOrigin | typeof ALL)}
            />
          </div>
          {rows.length === 0 ? (
            <p className={sharedTabStyles.state}>
              {items.length === 0
                ? 'Nenhuma secretaria no catálogo.'
                : 'Nenhuma secretaria com esta origem.'}
            </p>
          ) : (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.name}
            />
          )}
        </>
      ) : (
        <p className={sharedTabStyles.state}>Carregando…</p>
      )}

      {dialog?.kind === 'create' ? <CatalogEntryDialog onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'edit' ? (
        <CatalogEntryDialog entry={dialog.entry} onClose={() => setDialog(null)} />
      ) : null}
    </div>
  );
}
