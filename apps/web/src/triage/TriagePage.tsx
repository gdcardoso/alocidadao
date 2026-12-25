import { deadlineTag } from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Merge, UserCheck, Users } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { useNow } from '../format/use-now';
import { FilterSelect } from '../map/MapFilters';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { UNDO_WINDOW_MS, useOccurrenceActions } from '../occurrence/use-occurrence-actions';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { CategorySquare } from '../ui/CategorySquare';
import { RiskBadge } from '../ui/RiskBadge';
import { Checkbox } from '../ui/Checkbox';
import { EmptyQueue } from '../ui/EmptyQueue';
import { lateSummary, queueBands } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import { LoadError } from '../ui/LoadError';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ApiError } from '@alocidadao/api-client';
import { BatchAssignDialog, type BatchAssignChoice } from './BatchAssignDialog';
import { batchSummary, occurrencesLabel } from './batch-text';
import styles from './TriagePage.module.css';
import { withTeam } from '../format/team';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';

function uuidOrNull(value: string | null): string | null {
  return value && UUID.test(value) ? value : null;
}

function subtitle(total: number, late: string): string {
  const text =
    total === 1
      ? '1 ocorrência nova nas categorias das suas secretarias'
      : `${total} ocorrências novas nas categorias das suas secretarias`;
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
  const toast = useToast();
  const actions = useOccurrenceActions(tenantId);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  // Ocorrências de um lote esperando o Desfazer ou sendo enviadas: não entram em outro lote.
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(new Set());
  const [batchOpen, setBatchOpen] = useState(false);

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
  // A seleção vale só para o que está na tela (um filtro esconde, a seleção acompanha).
  const selectable = rows.filter((row) => !inFlight.has(row.occurrenceId));
  const selected = selectable.filter((row) => checked.has(row.occurrenceId));
  const stations = [...new Set(selected.map((row) => row.departmentId))];
  const sameStation = stations.length === 1;
  const allChecked = selectable.length > 0 && selected.length === selectable.length;

  function toggleRow(id: string, on: boolean) {
    setChecked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  function confirmBatch(choice: BatchAssignChoice) {
    const ids = selected.map((row) => row.occurrenceId);
    setBatchOpen(false);
    setChecked(new Set());
    setInFlight((current) => new Set([...current, ...ids]));
    const release = () =>
      setInFlight((current) => new Set([...current].filter((id) => !ids.includes(id))));
    // Avisa a equipe e muda o que o cidadão vê: vai com Desfazer, como o Juntar.
    toast.show(`Atribuindo ${occurrencesLabel(ids.length)} ${withTeam(choice.teamName, 'a')}.`, {
      durationMs: UNDO_WINDOW_MS,
      action: {
        label: 'Desfazer',
        onClick: () => {
          release();
          setChecked(new Set(ids));
          toast.show('Nada foi atribuído. A seleção voltou.');
        },
      },
      onExpire: () =>
        void actions
          .assignMany(ids, {
            teamId: choice.teamId,
            dueDate: choice.dueDate,
            instructions: choice.instructions,
          })
          .then((counts) => {
            release();
            toast.show(batchSummary(choice.teamName, counts));
          }),
    });
  }
  // A lista vem das mais antigas para as mais novas: a primeira atrasada é a mais antiga.
  // A lista vem das mais antigas para as mais novas; o resumo aponta a mais atrasada.
  const bandOf = queueBands(
    rows,
    (row) => row.occurrenceId,
    (row) => row.dueAt,
    now,
  );
  const lateRows = rows
    .filter((row) => bandOf(row) !== 'none')
    .toSorted((a, b) => Date.parse(a.dueAt!) - Date.parse(b.dueAt!));
  const late = lateSummary(lateRows.length, lateRows[0]?.dueAt ?? null, now);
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
        subtitleShort={
          data && late
            ? lateSummary(lateRows.length, lateRows[0]?.dueAt ?? null, now, { total: data.total })
            : undefined
        }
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
          {error ? <LoadError message={error} onRetry={() => void queue.refetch()} /> : null}
          {data && rows.length === 0 ? (
            <EmptyQueue current="triage" text="Nenhuma ocorrência nova." />
          ) : null}
          {rows.length > 0 ? (
            <>
              {/* Com a gaveta aberta ao lado, cartões: as colunas não cabem no que sobra. */}
              <div
                className={occurrenceId ? `${styles.tableWrap} ${styles.cards}` : styles.tableWrap}
              >
                <table className={styles.table}>
                  <colgroup>
                    <col className={styles.colRequest} />
                    <col className={styles.besideHide} />
                    <col className={`${styles.colReports} ${styles.wideOnly}`} />
                    <col className={styles.colElapsed} />
                    <col className={`${styles.colStation} ${styles.wideOnly}`} />
                    <col className={styles.colAction} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th scope="col">
                        <span className={styles.headCheck}>
                          <Checkbox
                            label="Selecionar todas as ocorrências da lista"
                            checked={allChecked}
                            indeterminate={selected.length > 0 && !allChecked}
                            disabled={selectable.length === 0}
                            onChange={(on) =>
                              setChecked(
                                on ? new Set(selectable.map((row) => row.occurrenceId)) : new Set(),
                              )
                            }
                          />
                          Ocorrência
                        </span>
                      </th>
                      <th scope="col" className={styles.besideHide}>
                        Local
                      </th>
                      <th scope="col" className={styles.wideOnly}>
                        Relatos
                      </th>
                      <th scope="col">Prazo</th>
                      <th scope="col" className={styles.wideOnly}>
                        Secretaria
                      </th>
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
                          aria-current={row.occurrenceId === occurrenceId || undefined}
                          data-checked={checked.has(row.occurrenceId) || undefined}
                          data-in-flight={inFlight.has(row.occurrenceId) || undefined}
                          onClick={() => update({ occurrenceId: row.occurrenceId })}
                        >
                          <td>
                            <div className={styles.request}>
                              <Checkbox
                                label={`Selecionar ${row.protocol}`}
                                checked={checked.has(row.occurrenceId)}
                                disabled={inFlight.has(row.occurrenceId)}
                                onChange={(on) => toggleRow(row.occurrenceId, on)}
                              />
                              <span className={styles.requestIcon}>
                                <CategorySquare
                                  icon={row.icon ?? 'circle-ellipsis'}
                                  iconGroup={row.iconGroup}
                                  size={36}
                                />
                              </span>
                              <div className={styles.requestText}>
                                <span className={styles.titleLine}>
                                  <strong>{row.categoryName}</strong>
                                  {row.hasRisk ? <RiskBadge size="sm" /> : null}
                                </span>
                                <span className={styles.protocol}>{row.protocol}</span>
                                {/* Tablet (768–1279): Relatos e Secretaria saem das colunas e vêm aqui,
                                    para o Local caber. */}
                                <span className={styles.inlineMeta}>
                                  <span>
                                    {row.requestCount === 1
                                      ? '1 relato'
                                      : `${row.requestCount} relatos`}
                                    {row.departmentName ? (
                                      <span className={styles.metaDept}>
                                        {` · Secretaria: ${row.departmentName}`}
                                      </span>
                                    ) : null}
                                  </span>
                                  {row.suggestionCount > 0 ? (
                                    <span className={styles.suggestion}>
                                      <Merge size={12} aria-hidden="true" />
                                      {row.suggestionCount === 1
                                        ? '+1 parecida'
                                        : `+${row.suggestionCount} parecidas`}
                                    </span>
                                  ) : null}
                                </span>
                                {/* Tabela compacta ao lado da gaveta (1280+): a coluna Local sai e
                                    o endereço vem numa linha só, embaixo. */}
                                {occurrenceId ? (
                                  <span
                                    className={styles.inlineAddress}
                                    title={row.address ?? undefined}
                                  >
                                    {row.address}
                                  </span>
                                ) : null}
                              </div>
                            </div>
                          </td>
                          <td className={styles.besideHide}>
                            <span className={styles.address} title={row.address ?? undefined}>
                              {row.address}
                            </span>
                          </td>
                          <td className={styles.wideOnly}>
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
                              <LateText band={bandOf(row)}>{deadlineTag(row.dueAt, now)}</LateText>
                            ) : (
                              <span className={styles.muted}>Sem prazo</span>
                            )}
                          </td>
                          <td className={`${styles.department} ${styles.wideOnly}`}>
                            {row.departmentName}
                          </td>
                          <td className={styles.actions}>
                            <button
                              type="button"
                              className={styles.analyze}
                              aria-label={`Abrir ${row.categoryName} ${row.protocol}`}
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
              {selected.length > 0 ? (
                <div className={styles.batchBar} role="region" aria-label="Seleção">
                  <p className={styles.batchText} aria-live="polite">
                    <strong>
                      {selected.length === 1 ? '1 selecionada' : `${selected.length} selecionadas`}
                    </strong>
                    {sameStation
                      ? ` · Secretaria: ${selected[0]!.departmentName}`
                      : ' · de secretarias diferentes: atribuir em lote junta só ocorrências da mesma secretaria'}
                  </p>
                  <Button variant="secondary" size="sm" onClick={() => setChecked(new Set())}>
                    Limpar
                  </Button>
                  <Button
                    size="sm"
                    icon={<UserCheck size={16} aria-hidden="true" />}
                    disabled={!sameStation}
                    onClick={() => setBatchOpen(true)}
                  >
                    {/* O número no botão: com a gaveta aberta ao lado, o "Atribuir a uma equipe"
                        dela atribui só a aberta. */}
                    {selected.length === 1
                      ? 'Atribuir a selecionada'
                      : `Atribuir as ${selected.length} selecionadas`}
                  </Button>
                </div>
              ) : null}
              <p className={styles.footer}>
                Mostrando {rows.length} de {data?.total ?? rows.length}
                <span className={styles.shortcuts}>
                  <kbd>J</kbd> próxima · <kbd>K</kbd> anterior · <kbd>Esc</kbd> fecha o painel
                </span>
              </p>
            </>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} beside />
      </div>
      {batchOpen && sameStation ? (
        <BatchAssignDialog
          rows={selected}
          onClose={() => setBatchOpen(false)}
          onConfirm={confirmBatch}
          onRemove={(ids) =>
            setChecked((current) => new Set([...current].filter((id) => !ids.includes(id))))
          }
        />
      ) : null}
    </div>
  );
}
