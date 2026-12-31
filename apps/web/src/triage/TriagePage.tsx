import { TRIAGE_SORTS, deadlineTag } from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Merge, Route, UserCheck, Users } from 'lucide-react';
import { useId, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatOpened } from '../format/opened';
import { useNow } from '../format/use-now';
import { ariaSort, describeQueueSort, writeQueueSort } from '../lists/queue-sort';
import { useQueueSort } from '../lists/use-queue-sort';
import { FilterSelect } from '../map/MapFilters';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useOpenOccurrencePage } from '../occurrence/occurrence-page';
import { UNDO_WINDOW_MS, useOccurrenceActions } from '../occurrence/use-occurrence-actions';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { CategorySquare } from '../ui/CategorySquare';
import { RiskBadge } from '../ui/RiskBadge';
import { SortHeader } from '../ui/SortHeader';
import { Checkbox } from '../ui/Checkbox';
import { EmptyQueue } from '../ui/EmptyQueue';
import { lateSummary, queueBands } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import { useToast } from '../ui/Toast';
import { TopBar } from '../ui/TopBar';
import { filterSummary } from '../ui/filter-summary';
import { useMediaQuery } from '../ui/use-media-query';
import { LoadError } from '../ui/LoadError';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ApiError } from '@alocidadao/api-client';
import { BatchAssignDialog, type BatchAssignChoice } from './BatchAssignDialog';
import { batchSummary, occurrencesLabel } from './batch-text';
import { TriageMap } from './TriageMap';
import {
  CreateRouteDialog,
  type CreateRouteChoice,
  type UnavailableStop,
} from '../routes/CreateRouteDialog';
import { routeBlockReason } from '../routes/route-draft';
import { ContestedBadge } from '../occurrence/ContestedBadge';
import styles from './TriagePage.module.css';
import { withTeam } from '../format/team';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';

/** Dica da linha que não entra no lote (#50). */
const SUGGESTION_PENDING_HINT = 'Decida sobre o relato parecido antes';

/** Lista | Mapa da Triagem. */
function ViewSwitch({
  mapView,
  onChange,
}: {
  mapView: boolean;
  onChange: (mapView: boolean) => void;
}) {
  return (
    <span className={styles.viewSwitch} role="group" aria-label="Ver a fila em">
      <button
        type="button"
        className={styles.toggle}
        aria-pressed={!mapView}
        onClick={() => onChange(false)}
      >
        Lista
      </button>
      <button
        type="button"
        className={styles.toggle}
        aria-pressed={mapView}
        onClick={() => onChange(true)}
      >
        Mapa
      </button>
    </span>
  );
}

function uuidOrNull(value: string | null): string | null {
  return value && UUID.test(value) ? value : null;
}

function subtitle(total: number, late: string, order: string): string {
  const text =
    total === 1
      ? '1 ocorrência nova das suas secretarias'
      : `${total} ocorrências novas das suas secretarias`;
  return `${text} · ${late || order}`;
}

/** O que dizer quando o roteiro não foi criado (fora o 409, que reabre o diálogo). */
function routeFailure(code: string | undefined): string {
  switch (code) {
    case 'route_mixed_departments':
      return 'O roteiro não foi criado: as ocorrências vão para secretarias diferentes. A seleção voltou.';
    case 'team_not_eligible':
      return 'O roteiro não foi criado: a equipe não atende essas ocorrências. A seleção voltou.';
    case 'due_date_in_past':
      return 'O roteiro não foi criado: o prazo já passou. A seleção voltou.';
    default:
      return 'O roteiro não foi criado. A seleção voltou; tente de novo.';
  }
}

/** W5 · Triagem: fila de ocorrências abertas, com o painel da ocorrência como gaveta. */
export function TriagePage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const openPage = useOpenOccurrencePage();
  const categoryId = uuidOrNull(params.get('categoria'));
  const onlySuggestions = params.get('sugestao') === '1';
  // Celular: Lista | Mapa vai para a linha do título (os filtros recolhem em "Filtros (n)").
  const narrow = useMediaQuery('(max-width: 767px)');
  const occurrenceId = uuidOrNull(params.get('ocorrencia'));
  const mapView = params.get('vista') === 'mapa';
  const now = useNow();
  const toast = useToast();
  const routeReasonId = useId();
  const actions = useOccurrenceActions(tenantId);
  const [checked, setChecked] = useState<ReadonlySet<string>>(new Set());
  // Ocorrências de um lote esperando o Desfazer ou sendo enviadas: não entram em outro lote.
  const [inFlight, setInFlight] = useState<ReadonlySet<string>>(new Set());
  const [batchOpen, setBatchOpen] = useState(false);
  // Roteiro (#13): o diálogo, e o que voltou de um envio recusado (409) para corrigir.
  const [routeOpen, setRouteOpen] = useState(false);
  const [routeRetry, setRouteRetry] = useState<{
    choice: CreateRouteChoice;
    unavailable: UnavailableStop[];
  } | null>(null);
  const [announce, setAnnounce] = useState('');
  const { choice: sort, sortBy, announcement } = useQueueSort(TRIAGE_SORTS);

  function update(next: {
    categoryId?: string | null;
    onlySuggestions?: boolean;
    occurrenceId?: string | null;
    mapView?: boolean;
  }) {
    const state = {
      categoryId: 'categoryId' in next ? next.categoryId : categoryId,
      onlySuggestions: next.onlySuggestions ?? onlySuggestions,
      occurrenceId: 'occurrenceId' in next ? next.occurrenceId : occurrenceId,
      mapView: next.mapView ?? mapView,
    };
    const search = new URLSearchParams();
    if (state.categoryId) search.set('categoria', state.categoryId);
    if (state.onlySuggestions) search.set('sugestao', '1');
    if (state.occurrenceId) search.set('ocorrencia', state.occurrenceId);
    if (state.mapView) search.set('vista', 'mapa');
    // A ordem escolhida fica: os filtros não a desfazem (#49).
    writeQueueSort(search, sort);
    setParams(search, { replace: true });
  }

  // A chave começa com 'triage': as ações do painel invalidam esse prefixo.
  const queue = useQuery({
    queryKey: ['triage', tenantId, categoryId, onlySuggestions, sort.sort, sort.order],
    queryFn: () =>
      session.withAuth(() =>
        api.panelTriage(tenantId, {
          ...(categoryId ? { categoryId } : {}),
          onlySuggestions,
          sort: sort.sort,
          order: sort.order,
        }),
      ),
    placeholderData: keepPreviousData,
  });
  // Opções de categoria: a fila sem os filtros (sem filtro, é a mesma consulta).
  const optionsQuery = useQuery({
    // Na mesma ordem da fila: sem filtro, é a mesma consulta (e o mesmo cache).
    queryKey: ['triage', tenantId, null, false, sort.sort, sort.order],
    queryFn: () =>
      session.withAuth(() =>
        api.panelTriage(tenantId, { onlySuggestions: false, sort: sort.sort, order: sort.order }),
      ),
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
  // A seleção vale só para o que está na tela (um filtro esconde, a seleção acompanha). Linha com
  // relato parecido sem decisão não entra no lote: a decisão vem antes de atribuir (#50).
  const selectable = rows.filter(
    (row) => !inFlight.has(row.occurrenceId) && row.suggestionCount === 0,
  );
  const selected = selectable.filter((row) => checked.has(row.occurrenceId));
  const stations = [...new Set(selected.map((row) => row.departmentId))];
  const sameStation = stations.length === 1;
  // Seleção misturada: a secretaria com mais selecionadas vira a saída de um clique ("Manter só
  // Obras (2)"), em vez de desmarcar uma por uma.
  const keepGroup = sameStation
    ? null
    : stations
        .map((departmentId) => {
          const group = selected.filter((row) => row.departmentId === departmentId);
          return { departmentId, name: group[0]!.departmentName, count: group.length };
        })
        .toSorted((a, b) => b.count - a.count)[0]!;
  const allChecked = selectable.length > 0 && selected.length === selectable.length;

  function toggleRow(id: string, on: boolean) {
    setChecked((current) => {
      const next = new Set(current);
      if (on) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  /**
   * Soma ocorrências à seleção (mapa, área, visíveis ou próximos) e devolve quantas entraram. Com
   * `quiet`, quem chamou faz o anúncio ("Selecionar próximos" diz também quantas achou).
   */
  function addToSelection(ids: readonly string[], quiet = false): number {
    const open = new Set(selectable.map((row) => row.occurrenceId));
    const fresh = ids.filter((id) => open.has(id) && !checked.has(id));
    setChecked((current) => new Set([...current, ...fresh]));
    if (quiet) return fresh.length;
    setAnnounce(
      fresh.length === 0
        ? 'Nenhuma ocorrência nova entrou na seleção.'
        : fresh.length === 1
          ? '1 ocorrência entrou na seleção.'
          : `${fresh.length} ocorrências entraram na seleção.`,
    );
    return fresh.length;
  }

  // Secretarias diferentes travam os dois botões pelo mesmo motivo: uma frase só, lida pelos dois.
  const mixedReason = sameStation
    ? null
    : 'Atribuir em lote e criar roteiro juntam ocorrências de uma secretaria só: deixe na seleção as de uma delas.';
  const routeReason = mixedReason ?? routeBlockReason(selected);
  // A fila mudou e a seleção esvaziou com o diálogo aberto: ele fecha, em vez de voltar depois.
  if (routeOpen && selected.length === 0 && data) setRouteOpen(false);

  function confirmRoute(choice: CreateRouteChoice) {
    const ids = choice.stops;
    // Protocolo e endereço guardados antes do envio: no 409 as que mudaram já saíram da fila.
    const snapshot = new Map(
      selected.map((row) => [
        row.occurrenceId,
        { occurrenceId: row.occurrenceId, protocol: row.protocol, address: row.address },
      ]),
    );
    setRouteOpen(false);
    setRouteRetry(null);
    setChecked(new Set());
    setInFlight((current) => new Set([...current, ...ids]));
    const release = () =>
      setInFlight((current) => new Set([...current].filter((id) => !ids.includes(id))));
    // Como o lote: o envio espera o Desfazer (não há como desfazer uma atribuição depois).
    toast.show(`Criando o roteiro ${choice.name} para ${withTeam(choice.teamName)}.`, {
      durationMs: UNDO_WINDOW_MS,
      action: {
        label: 'Desfazer',
        onClick: () => {
          release();
          setChecked(new Set(ids));
          toast.show('O roteiro não foi criado. A seleção voltou.');
        },
      },
      onExpire: () =>
        void actions
          .createRoute({
            name: choice.name,
            teamId: choice.teamId,
            dueDate: choice.dueDate,
            instructions: choice.instructions,
            stops: ids,
          })
          .then((outcome) => {
            release();
            if (outcome.ok) {
              toast.show(
                `Roteiro ${choice.name} criado com ${ids.length} paradas para ${withTeam(choice.teamName)}.`,
              );
              return;
            }
            setChecked(new Set(ids));
            if (outcome.code === 'route_stops_unavailable') {
              setRouteRetry({
                choice,
                unavailable: outcome.unavailable.flatMap((id) => {
                  const stop = snapshot.get(id);
                  return stop ? [stop] : [];
                }),
              });
              setRouteOpen(true);
              // Também em aviso: quem saiu da Triagem durante o Desfazer não vê o diálogo.
              toast.show(
                `O roteiro não foi criado: ${
                  outcome.unavailable.length === 1
                    ? '1 ocorrência mudou de situação'
                    : `${outcome.unavailable.length} ocorrências mudaram de situação`
                }. Confira na Triagem.`,
              );
              return;
            }
            toast.show(routeFailure(outcome.code));
          }),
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
  // A lista pode vir em qualquer ordem (#49): as atrasadas vão pelo prazo, e o resumo aponta a
  // mais atrasada.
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
        subtitle={data ? subtitle(data.total, late, describeQueueSort(sort)) : undefined}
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
        // No celular, Categoria e "Só com relato parecido" recolhem em "Filtros (n)", como nas
        // outras abas, e Lista | Mapa fica à vista na linha do título (A257).
        activeFilters={(categoryId ? 1 : 0) + (onlySuggestions ? 1 : 0)}
        activeSummary={filterSummary([
          categoryId && (categoryName ?? '…'),
          onlySuggestions && 'Só com relato parecido',
        ])}
        titleAction={
          narrow ? (
            <ViewSwitch mapView={mapView} onChange={(next) => update({ mapView: next })} />
          ) : undefined
        }
        filters={
          <>
            <FilterSelect
              name="Atividade"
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
            {narrow ? null : (
              <ViewSwitch mapView={mapView} onChange={(next) => update({ mapView: next })} />
            )}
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
              {mapView ? (
                <TriageMap
                  rows={rows}
                  checked={checked}
                  inFlight={inFlight}
                  onToggle={(id) => toggleRow(id, !checked.has(id))}
                  onAdd={addToSelection}
                />
              ) : null}
              {/* Com a gaveta aberta ao lado, cartões: as colunas não cabem no que sobra. */}
              <div
                hidden={mapView}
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
                      <th scope="col" aria-sort={ariaSort(sort, 'opened')}>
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
                          <SortHeader
                            label="Ocorrência"
                            sortName="abertura"
                            column="opened"
                            choice={sort}
                            onSort={sortBy}
                          />
                        </span>
                      </th>
                      <th scope="col" className={styles.besideHide}>
                        Local
                      </th>
                      <th scope="col" className={styles.wideOnly}>
                        Relatos
                      </th>
                      <th scope="col" aria-sort={ariaSort(sort, 'due')}>
                        <SortHeader
                          label="Prazo"
                          sortName="prazo"
                          column="due"
                          choice={sort}
                          onSort={sortBy}
                        />
                      </th>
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
                          data-row-id={row.occurrenceId}
                          // O clique abre a tela cheia; J/K seguem abrindo a prévia ao lado (#47).
                          onClick={() => openPage(row.occurrenceId, row.protocol)}
                        >
                          <td>
                            <div className={styles.request}>
                              <Checkbox
                                label={
                                  row.suggestionCount > 0
                                    ? `Selecionar ${row.protocol}: ${SUGGESTION_PENDING_HINT.toLowerCase()}`
                                    : `Selecionar ${row.protocol}`
                                }
                                title={
                                  row.suggestionCount > 0 ? SUGGESTION_PENDING_HINT : undefined
                                }
                                checked={checked.has(row.occurrenceId)}
                                disabled={inFlight.has(row.occurrenceId) || row.suggestionCount > 0}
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
                                  {row.contestedAt ? <ContestedBadge size="sm" /> : null}
                                </span>
                                <span className={styles.protocol}>{row.protocol}</span>
                                {/* Abertura: o primeiro relato da ocorrência (#49). Linha própria: a coluna é
                                    estreita, e ao lado do protocolo a data quebrava no meio. */}
                                <time
                                  className={`${styles.protocol} ${styles.opened}`}
                                  dateTime={row.openedAt}
                                >
                                  {formatOpened(new Date(row.openedAt), now)}
                                </time>
                                {/* Tablet (768–1279): Relatos e Secretaria saem das colunas e vêm aqui,
                                    para o Local caber. */}
                                <span className={styles.inlineMeta}>
                                  <span>
                                    {row.requestCount === 1
                                      ? '1 relato'
                                      : `${row.requestCount} relatos`}
                                    {row.departmentName ? (
                                      <span className={styles.metaDept}>
                                        {` · ${row.departmentName}`}
                                      </span>
                                    ) : null}
                                  </span>
                                  {row.suggestionCount > 0 ? (
                                    <span
                                      className={styles.suggestion}
                                      title={
                                        row.suggestionCount === 1
                                          ? '1 parecida'
                                          : `${row.suggestionCount} parecidas`
                                      }
                                    >
                                      <Merge size={12} aria-hidden="true" />+{row.suggestionCount}
                                      {/* Ao lado da gaveta, só "+1": com a palavra, a linha do
                                          protocolo quebrava e a linha ficava mais alta (A268). */}
                                      <span className={styles.suggestionWord}>
                                        {row.suggestionCount === 1 ? ' parecida' : ' parecidas'}
                                      </span>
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
                              // Pelo prazo mais próximo, as mais atrasadas já estão no topo (A304); em
                              // qualquer outra ordem, o selo as aponta (#49).
                              <LateText
                                band={bandOf(row)}
                                marker={!(sort.sort === 'due' && sort.order === 'asc')}
                              >
                                {deadlineTag(row.dueAt, now)}
                              </LateText>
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
                                openPage(row.occurrenceId, row.protocol);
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
                      ? ` · ${selected[0]!.departmentName}`
                      : ' · de secretarias diferentes'}
                  </p>
                  {keepGroup ? (
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setChecked(
                          new Set(
                            selected
                              .filter((row) => row.departmentId === keepGroup.departmentId)
                              .map((row) => row.occurrenceId),
                          ),
                        )
                      }
                    >
                      {`Manter só ${keepGroup.name} (${keepGroup.count})`}
                    </Button>
                  ) : null}
                  <Button variant="secondary" size="sm" onClick={() => setChecked(new Set())}>
                    Limpar
                  </Button>
                  <Button
                    size="sm"
                    icon={<UserCheck size={16} aria-hidden="true" />}
                    disabled={!sameStation}
                    aria-describedby={mixedReason ? routeReasonId : undefined}
                    onClick={() => setBatchOpen(true)}
                  >
                    {/* O número no botão: com a gaveta aberta ao lado, o "Atribuir a uma equipe"
                        dela atribui só a aberta. */}
                    {selected.length === 1
                      ? 'Atribuir a selecionada'
                      : `Atribuir as ${selected.length} selecionadas`}
                  </Button>
                  <Button
                    size="sm"
                    variant="secondary"
                    icon={<Route size={16} aria-hidden="true" />}
                    disabled={routeReason !== null}
                    aria-describedby={routeReason ? routeReasonId : undefined}
                    onClick={() => setRouteOpen(true)}
                  >
                    Criar roteiro
                  </Button>
                  {routeReason ? (
                    <p id={routeReasonId} className={styles.routeReason}>
                      {routeReason}
                    </p>
                  ) : null}
                </div>
              ) : null}
              <p className={styles.footer}>
                Mostrando {rows.length} de {data?.total ?? rows.length}
                {mapView ? null : (
                  // No mapa não há linhas a percorrer: a dica só vale na Lista (A266).
                  <span className={styles.shortcuts}>
                    <kbd>J</kbd> próxima · <kbd>K</kbd> anterior · <kbd>Esc</kbd> fecha o painel
                  </span>
                )}
              </p>
            </>
          ) : null}
        </div>
        <OccurrenceDrawer
          tenantId={tenantId}
          beside
          onSelectNearby={(ids) => addToSelection(ids, true)}
        />
      </div>
      <p className={styles.srOnly} aria-live="polite">
        {announce}
      </p>
      <p role="status" className={styles.srOnly}>
        {announcement}
      </p>
      {routeOpen && selected.length > 0 ? (
        <CreateRouteDialog
          rows={selected}
          unavailable={routeRetry?.unavailable}
          initial={routeRetry?.choice}
          onClose={() => {
            setRouteOpen(false);
            setRouteRetry(null);
          }}
          onConfirm={confirmRoute}
          onRemove={(ids) => {
            // Sem nenhum relato, o diálogo fecha (não reabre sozinho na próxima seleção).
            if (selected.every((item) => ids.includes(item.occurrenceId))) setRouteOpen(false);
            setChecked((current) => new Set([...current].filter((id) => !ids.includes(id))));
            setRouteRetry((current) =>
              current
                ? {
                    ...current,
                    unavailable: current.unavailable.filter(
                      (stop) => !ids.includes(stop.occurrenceId),
                    ),
                  }
                : null,
            );
          }}
        />
      ) : null}
      {batchOpen && sameStation ? (
        <BatchAssignDialog
          rows={selected}
          onClose={() => setBatchOpen(false)}
          onConfirm={confirmBatch}
        />
      ) : null}
    </div>
  );
}
