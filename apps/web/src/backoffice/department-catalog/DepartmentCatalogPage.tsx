import {
  departmentNameKey,
  DEPARTMENT_CATALOG_ORIGINS,
  type CatalogEntry,
  type DepartmentCatalogOrigin,
} from '@alocidadao/shared';
import { Plus, Search } from 'lucide-react';
import { useDeferredValue, useState } from 'react';
import { FilterSelect } from '../../map/MapFilters';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { CardMeta } from '../../ui/CardMeta';
import { DataTable, type DataTableColumn } from '../../ui/DataTable';
import { RowMenu } from '../../ui/RowMenu';
import { useToast } from '../../ui/Toast';
import { TopBar } from '../../ui/TopBar';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import { useBackofficeContext } from '../use-backoffice-context';
import { catalogErrorMessage, isStaleCatalogRefusal } from './catalog-errors';
import { ORIGIN_LABELS, tenantCountLabel } from './catalog-labels';
import { useDepartmentCatalog, useSaveCatalogEntry } from './catalog-queries';
import { CatalogEntryDialog } from './CatalogEntryDialog';
import styles from './DepartmentCatalogPage.module.css';

const ALL = '';

/**
 * Cartão do celular numa leitura só: "Nenhuma prefeitura · Lista base", com o selo de Migração e
 * de Inativa quando houver (ativa é o comum e não precisa de selo).
 */
function catalogCardMeta(row: CatalogEntry) {
  return (
    <CardMeta
      items={[
        row.tenantCount === 0 ? 'Nenhuma prefeitura' : tenantCountLabel(row.tenantCount),
        row.origin === 'migration' ? (
          <Badge key="origin" tone="warning">
            {ORIGIN_LABELS[row.origin]}
          </Badge>
        ) : (
          ORIGIN_LABELS[row.origin]
        ),
        row.active ? null : (
          <Badge key="inactive" tone="muted">
            Inativa
          </Badge>
        ),
      ]}
    />
  );
}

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

  const [search, setSearch] = useState('');
  const searchKey = departmentNameKey(useDeferredValue(search));

  const items = query.data?.items ?? [];
  // Busca pelo nome, sem acento nem caixa (a mesma chave do seletor do catálogo).
  const rows = items.filter(
    (entry) =>
      (origin === ALL || entry.origin === origin) &&
      (searchKey === '' || departmentNameKey(entry.name).includes(searchKey)),
  );
  const filtered = origin !== ALL || searchKey !== '';
  const activeCount = items.filter((entry) => entry.active).length;
  const subtitle = query.data
    ? filtered
      ? `${rows.length} de ${items.length} no catálogo`
      : `${items.length} no catálogo · ${activeCount} ${activeCount === 1 ? 'ativa' : 'ativas'}`
    : undefined;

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
      cardHide: true,
      render: (row) => (row.tenantCount === 0 ? 'Nenhuma' : tenantCountLabel(row.tenantCount)),
    },
    {
      key: 'origin',
      header: 'Origem',
      width: 160,
      secondary: true,
      cardHide: true,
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
      cardHide: true,
      render: (row) =>
        // Selo só para o que foge do comum: a ativa é a regra e fica em texto.
        row.active ? (
          <span className={styles.muted}>Ativa</span>
        ) : (
          <Badge tone="muted">Inativa</Badge>
        ),
    },
    ...(isAdmin
      ? [
          {
            key: 'actions',
            header: '',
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
    <>
      <TopBar
        title="Secretarias"
        subtitle={subtitle}
        // A busca e a Origem ficam na mesma linha (no celular, embaixo do título), e "Nova
        // secretaria" ao lado do título: o cabeçalho fixo não toma a tela da lista.
        actions={
          <div className={styles.actions}>
            <div className={styles.search}>
              <Search size={16} aria-hidden="true" className={styles.searchIcon} />
              <input
                type="search"
                aria-label="Buscar secretaria"
                placeholder="Buscar secretaria"
                className={styles.searchInput}
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
            </div>
            {query.data ? (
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
            ) : null}
          </div>
        }
        titleAction={
          isAdmin ? (
            <Button
              size="md"
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={() => setDialog({ kind: 'create' })}
            >
              Nova secretaria
            </Button>
          ) : undefined
        }
      />
      <main className={styles.page}>
        <p className={sharedTabStyles.hint}>
          Catálogo de onde saem as secretarias de cada prefeitura. O nome vale para todas as
          prefeituras que usam a secretaria.
          {isAdmin ? null : ' Só o Admin da equipe altera o catálogo.'}
        </p>

        {query.isError ? (
          <div role="alert" className={sharedTabStyles.error}>
            <span>Não foi possível carregar o catálogo de secretarias.</span>
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : query.data ? (
          rows.length === 0 ? (
            <div className={`${sharedTabStyles.state} ${styles.empty}`}>
              <p>
                {items.length === 0
                  ? 'Nenhuma secretaria no catálogo.'
                  : searchKey !== ''
                    ? `Nenhuma secretaria com “${search.trim()}”${origin === ALL ? '' : ' nesta origem'}.`
                    : 'Nenhuma secretaria com esta origem.'}
              </p>
              {items.length === 0 ? null : searchKey !== '' ? (
                <Button variant="secondary" size="sm" onClick={() => setSearch('')}>
                  Limpar busca
                </Button>
              ) : (
                <Button variant="secondary" size="sm" onClick={() => setOrigin(ALL)}>
                  Ver todas as origens
                </Button>
              )}
            </div>
          ) : (
            <DataTable
              columns={columns}
              rows={rows}
              rowKey={(row) => row.id}
              rowLabel={(row) => row.name}
              cardMeta={catalogCardMeta}
            />
          )
        ) : (
          <p className={sharedTabStyles.state}>Carregando…</p>
        )}
      </main>

      {dialog?.kind === 'create' ? <CatalogEntryDialog onClose={() => setDialog(null)} /> : null}
      {dialog?.kind === 'edit' ? (
        <CatalogEntryDialog entry={dialog.entry} onClose={() => setDialog(null)} />
      ) : null}
    </>
  );
}
