import { deadlineTag } from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Merge, Users } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsedShort } from '../format/elapsed';
import { useNow } from '../format/use-now';
import { FilterSelect } from '../map/MapFilters';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import { CategorySquare } from '../ui/CategorySquare';
import { EmptyQueue } from '../ui/EmptyQueue';
import { lateBand, lateSummary } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import { TopBar } from '../ui/TopBar';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ApiError } from '@alocidadao/api-client';
import styles from './TriagePage.module.css';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';

function uuidOrNull(value: string | null): string | null {
  return value && UUID.test(value) ? value : null;
}

function subtitle(total: number, late: string): string {
  const text =
    total === 1
      ? '1 ocorrência nova nas categorias dos seus postos'
      : `${total} ocorrências novas nas categorias dos seus postos`;
  return late ? `${text} · ${late}` : `${text} · mais antigas primeiro`;
}

/** W5 · Triagem: fila de ocorrências abertas, com o painel da ocorrência como gaveta. */
export function TriagePage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const categoryId = uuidOrNull(params.get('categoria'));
  const onlySuggestions = params.get('sugestao') === '1';
  const occurrenceId = uuidOrNull(params.get('ocorrencia'));
  const now = useNow();

  function update(next: {
    categoryId?: string | null;
    onlySuggestions?: boolean;
    occurrenceId?: string | null;
  }) {
    const state = {
      categoryId: 'categoryId' in next ? next.categoryId : categoryId,
      onlySuggestions: next.onlySuggestions ?? onlySuggestions,
      occurrenceId: 'occurrenceId' in next ? next.occurrenceId : occurrenceId,
    };
    const search = new URLSearchParams();
    if (state.categoryId) search.set('categoria', state.categoryId);
    if (state.onlySuggestions) search.set('sugestao', '1');
    if (state.occurrenceId) search.set('ocorrencia', state.occurrenceId);
    setParams(search, { replace: true });
  }

  // A chave começa com 'triage': as ações do painel invalidam esse prefixo.
  const queue = useQuery({
    queryKey: ['triage', tenantId, categoryId, onlySuggestions],
    queryFn: () =>
      session.withAuth(() =>
        api.panelTriage(tenantId, { ...(categoryId ? { categoryId } : {}), onlySuggestions }),
      ),
    placeholderData: keepPreviousData,
  });
  // Opções de categoria: a fila sem os filtros (sem filtro, é a mesma consulta).
  const optionsQuery = useQuery({
    queryKey: ['triage', tenantId, null, false],
    queryFn: () => session.withAuth(() => api.panelTriage(tenantId, { onlySuggestions: false })),
    placeholderData: keepPreviousData,
  });
  const categories = useMemo(() => {
    const byId = new Map<string, string>();
    for (const row of optionsQuery.data?.items ?? []) byId.set(row.categoryId, row.categoryName);
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [optionsQuery.data]);
  const categoryName = categories.find((item) => item.id === categoryId)?.name;

  const data = queue.data;
  const rows = data?.items ?? [];
  // A lista vem das mais antigas para as mais novas: a primeira atrasada é a mais antiga.
  // A lista vem das mais antigas para as mais novas; o resumo aponta a mais atrasada.
  const lateRows = rows
    .filter((row) => row.dueAt && lateBand(new Date(row.dueAt), now) !== 'none')
    .toSorted((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const late = lateSummary(
    lateRows.length,
    lateRows[0] ? formatElapsedShort(new Date(lateRows[0].dueAt!), now) : null,
    'a mais atrasada há',
  );
  useRowShortcuts(
    rows.map((row) => row.occurrenceId),
    occurrenceId,
    (id) => update({ occurrenceId: id }),
  );
  const error = queue.error
    ? queue.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  return (
    <div className={styles.page}>
      <TopBar
        title="Minha fila"
        tabs={<QueueTabs />}
        subtitle={data ? subtitle(data.total, late) : undefined}
        actions={
          <Link to="/mapa" className={styles.mapLink}>
            <MapIcon size={16} aria-hidden="true" />
            Ver no mapa
          </Link>
        }
        filters={
          <>
            <FilterSelect
              name="Categoria"
              valueLabel={categoryId ? (categoryName ?? '…') : ALL}
              value={categoryId ?? ALL}
              options={[
                { value: ALL, label: ALL },
                ...categories.map((item) => ({ value: item.id, label: item.name })),
                ...(categoryId && !categoryName ? [{ value: categoryId, label: '…' }] : []),
              ]}
              onChange={(value) => update({ categoryId: value === ALL ? null : value })}
            />
            <button
              type="button"
              className={styles.toggle}
              aria-pressed={onlySuggestions}
              onClick={() => update({ onlySuggestions: !onlySuggestions })}
            >
              Só com relato parecido
            </button>
          </>
        }
      />
      <div className={styles.area}>
        <div className={styles.content}>
          {error ? <p className={styles.state}>{error}</p> : null}
          {data && rows.length === 0 ? (
            <EmptyQueue current="triage" text="Nenhuma ocorrência nova." />
          ) : null}
          {rows.length > 0 ? (
            <>
              <div className={styles.tableWrap}>
                <table className={styles.table}>
                  <colgroup>
                    <col className={styles.colRequest} />
                    <col />
                    <col className={styles.colReports} />
                    <col className={styles.colElapsed} />
                    <col className={styles.colStation} />
                    <col className={styles.colAction} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">Ocorrência</th>
                      <th scope="col">Local</th>
                      <th scope="col">Relatos</th>
                      <th scope="col">Prazo</th>
                      <th scope="col">Posto</th>
                      <th scope="col">
                        <span className={styles.srOnly}>Ações</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((row) => {
                      return (
                        <tr
                          key={row.occurrenceId}
                          className={styles.row}
                          data-selected={row.occurrenceId === occurrenceId}
                          onClick={() => update({ occurrenceId: row.occurrenceId })}
                        >
                          <td>
                            <div className={styles.request}>
                              <CategorySquare
                                icon={row.icon ?? 'circle-ellipsis'}
                                iconGroup={row.iconGroup}
                                size={36}
                              />
                              <div className={styles.requestText}>
                                <strong>{row.categoryName}</strong>
                                <span className={styles.protocol}>{row.protocol}</span>
                              </div>
                            </div>
                          </td>
                          <td>{row.address}</td>
                          <td>
                            <div className={styles.reports}>
                              <Users size={14} aria-hidden="true" className={styles.muted} />
                              <strong>{row.requestCount}</strong>
                              {row.suggestionCount > 0 ? (
                                <span className={styles.suggestion}>
                                  <Merge size={12} aria-hidden="true" />
                                  {row.suggestionCount === 1
                                    ? '+1 parecida'
                                    : `+${row.suggestionCount} parecidas`}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td>
                            {row.dueAt ? (
                              <LateText band={lateBand(new Date(row.dueAt), now)}>
                                {deadlineTag(row.dueAt, now)}
                              </LateText>
                            ) : (
                              <span className={styles.muted}>Sem prazo</span>
                            )}
                          </td>
                          <td className={styles.department}>{row.departmentName}</td>
                          <td className={styles.actions}>
                            <button
                              type="button"
                              className={styles.analyze}
                              onClick={(event) => {
                                event.stopPropagation();
                                update({ occurrenceId: row.occurrenceId });
                              }}
                            >
                              Abrir
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <p className={styles.footer}>
                Mostrando {rows.length} de {data?.total ?? rows.length}
                <span className={styles.shortcuts}>
                  <kbd>J</kbd> próxima · <kbd>K</kbd> anterior · <kbd>Esc</kbd> fecha o painel
                </span>
              </p>
            </>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} />
      </div>
    </div>
  );
}
