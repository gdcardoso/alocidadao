import { ApiError } from '@alocidadao/api-client';
import {
  DEFAULT_QUEUE_SORT,
  STATION_QUEUE_SORTS,
  WORK_ORDER_STATUS_LABELS,
  deadlineTag,
  type StationQueueItem,
} from '@alocidadao/shared';
import { keepPreviousData, useQueries, useQuery } from '@tanstack/react-query';
import { Map as MapIcon, Users } from 'lucide-react';
import { Fragment, useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
import { formatOpened } from '../format/opened';
import { ariaSort, compareQueueRows, describeQueueSort, writeQueueSort } from '../lists/queue-sort';
import { useQueueSort } from '../lists/use-queue-sort';
import { SortHeader } from '../ui/SortHeader';
import { useNow } from '../format/use-now';
import { ClearFiltersButton, FilterSelect } from '../map/MapFilters';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useOpenOccurrencePage } from '../occurrence/occurrence-page';
import { useSession } from '../session/SessionProvider';
import { QueueTabs } from '../shell/QueueTabs';
import { usePanel } from '../shell/use-panel';
import styles from '../triage/TriagePage.module.css';
import { CategorySquare } from '../ui/CategorySquare';
import { RiskBadge } from '../ui/RiskBadge';
import { EmptyQueue } from '../ui/EmptyQueue';
import { lateSummary, queueBands } from '../ui/late-band';
import { deadlineFor } from '../format/owned-deadline';
import { LateText } from '../ui/LateText';
import { TopBar } from '../ui/TopBar';
import { LoadError } from '../ui/LoadError';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import own from './StationQueuePage.module.css';
import { matchesQueueSearch } from '../lists/queue-search';
import { QueueSearch } from '../lists/QueueSearch';
import { STEP_WHERE_LABELS } from '../format/step-where';
import { filterSummary } from '../ui/filter-summary';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';
/** `?posto=todos`: as filas de todos os postos da pessoa, juntas pelo prazo. */
const ALL_STATIONS = 'todos';

/** Linha da fila com o posto (na visão de todos os postos). */
type QueueRow = StationQueueItem & { stationName?: string };

/** Prazo mais próximo primeiro (vencidas no topo); sem prazo por último: o resumo de atraso. */
function byDue(a: StationQueueItem, b: StationQueueItem): number {
  if (a.stepDueAt === b.stepDueAt) return a.enteredAt.localeCompare(b.enteredAt);
  if (!a.stepDueAt) return 1;
  if (!b.stepDueAt) return -1;
  return a.stepDueAt.localeCompare(b.stepDueAt);
}

function uuidOrNull(value: string | null): string | null {
  return value && UUID.test(value) ? value : null;
}

function stepTypeOrNull(value: string | null): 'review' | 'field' | null {
  return value === 'review' || value === 'field' ? value : null;
}

/**
 * Segunda linha da etapa: com atividade, a situação e a equipe (a situação antes, para
 * sobreviver às reticências em coluna estreita). Sem atividade, nada: o tipo da etapa
 * ("Análise", "Campo") é vocabulário do motor de fluxo e só empurrava a equipe para fora.
 */
function stageDetail(row: QueueRow): string[] | null {
  const order = row.activeWorkOrder;
  if (!order) return null;
  // "Revisão" com "Aguardando revisão", "Impedimento" com "Impedida": a etapa já diz a
  // situação, e repeti-la cortava a equipe nas reticências. Fica só a equipe.
  const echo = STATUS_ECHO[order.status];
  if (echo?.test(row.stepName)) return [order.teamName];
  return [WORK_ORDER_STATUS_LABELS[order.status], order.teamName];
}

const STATUS_ECHO: Partial<Record<keyof typeof WORK_ORDER_STATUS_LABELS, RegExp>> = {
  awaiting_review: /revis/i,
  impeded: /imped/i,
};

/**
 * `Obras · 13 de 15 ocorrências dos seus postos · abertura mais recente primeiro`. Com um posto só
 * (ou antes de saber a soma), sem o "de N". Com atrasadas, o atraso toma o lugar da ordem.
 */
function subtitle(
  stationName: string,
  total: number,
  allTotal: number | null,
  late: string,
  order: string,
  fieldCount = 0,
): string {
  // "Em campo" entra na conta: por isso "Todas" passa da soma das abas Triagem, Revisão,
  // Impedimentos e Concessionária, e a frase diz quantas estão com as equipes (J05).
  const inField = fieldCount > 0 ? `, ${fieldCount} em campo` : '';
  const countText =
    total > 0 && allTotal !== null && allTotal !== total
      ? `${total} de ${allTotal} ${allTotal === 1 ? 'ocorrência' : 'ocorrências'} das suas secretarias${inField}`
      : total === 0
        ? 'nenhuma ocorrência com as secretarias'
        : total === 1
          ? `1 ocorrência com as secretarias${inField}`
          : `${total} ocorrências com as secretarias${inField}`;
  return `${stationName} · ${countText} · ${late || order}`;
}

/** Fila operacional de ocorrências no posto selecionado (Fase 3 · Workflow de Postos). */
export function StationQueuePage() {
  const { tenantId, context } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const openPage = useOpenOccurrencePage();
  const requestedAll = params.get('posto') === ALL_STATIONS;
  const requestedStationId = uuidOrNull(params.get('posto'));
  const categoryId = uuidOrNull(params.get('categoria'));
  const stepType = stepTypeOrNull(params.get('tipo'));
  const occurrenceId = uuidOrNull(params.get('ocorrencia'));
  const term = params.get('q') ?? '';
  function setTerm(value: string) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        if (value) search.set('q', value);
        else search.delete('q');
        return search;
      },
      { replace: true },
    );
  }
  const now = useNow();
  const { choice: sort, sortBy, announcement } = useQueueSort(STATION_QUEUE_SORTS);

  const stations = useMemo(
    () => context.departments.toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [context.departments],
  );

  // Total de cada posto (a mesma busca da fila, sem filtros): aparece no filtro de posto e
  // decide onde a fila abre, para o número do menu (a soma dos postos) não enganar.
  const stationTotals = useQueries({
    queries: stations.map((station) => ({
      // Na ordem padrão, como a fila sem filtro e sem ordem escolhida: o mesmo cache.
      queryKey: [
        'station-queue',
        tenantId,
        station.id,
        null,
        null,
        DEFAULT_QUEUE_SORT.sort,
        DEFAULT_QUEUE_SORT.order,
      ],
      queryFn: () =>
        session.withAuth(() =>
          api.panelStationQueue(tenantId, station.id, {
            sort: DEFAULT_QUEUE_SORT.sort,
            order: DEFAULT_QUEUE_SORT.order,
          }),
        ),
    })),
  });
  const totals = new Map<string, number>();
  stations.forEach((station, index) => {
    const total = stationTotals[index]?.data?.total;
    if (total !== undefined) totals.set(station.id, total);
  });
  const totalsSettled = stationTotals.every((q) => !q.isPending);
  // Com mais de um posto, a fila abre em todos: o número do menu (a soma) bate com a lista.
  const showAll =
    stations.length > 1 &&
    (requestedAll || !requestedStationId || !stations.some((s) => s.id === requestedStationId));
  const stationId = showAll
    ? ALL_STATIONS
    : ((requestedStationId && stations.some((s) => s.id === requestedStationId)
        ? requestedStationId
        : stations[0]?.id) ?? null);
  const allTotal = totalsSettled
    ? [...totals.values()].reduce((sum, value) => sum + value, 0)
    : null;

  const selectedStation = stations.find((s) => s.id === stationId);

  function update(next: {
    stationId?: string | null;
    categoryId?: string | null;
    stepType?: 'review' | 'field' | null;
    occurrenceId?: string | null;
  }) {
    const state = {
      stationId: 'stationId' in next ? next.stationId : stationId,
      categoryId: 'categoryId' in next ? next.categoryId : categoryId,
      stepType: 'stepType' in next ? next.stepType : stepType,
      occurrenceId: 'occurrenceId' in next ? next.occurrenceId : occurrenceId,
    };
    const search = new URLSearchParams();
    if (state.stationId) search.set('posto', state.stationId);
    if (state.categoryId) search.set('categoria', state.categoryId);
    if (state.stepType) search.set('tipo', state.stepType);
    if (state.occurrenceId) search.set('ocorrencia', state.occurrenceId);
    // A ordem escolhida fica: os filtros não a desfazem (#49).
    writeQueueSort(search, sort);
    setParams(search, { replace: true });
  }

  const queue = useQuery({
    queryKey: ['station-queue', tenantId, stationId, categoryId, stepType, sort.sort, sort.order],
    queryFn: async (): Promise<{ stationName: string; total: number; items: QueueRow[] }> => {
      const filters = {
        ...(categoryId ? { categoryId } : {}),
        ...(stepType ? { stepType } : {}),
        sort: sort.sort,
        order: sort.order,
      };
      if (stationId !== ALL_STATIONS) {
        return session.withAuth(() => api.panelStationQueue(tenantId, stationId!, filters));
      }
      const all = await Promise.all(
        stations.map((station) =>
          session.withAuth(() => api.panelStationQueue(tenantId, station.id, filters)),
        ),
      );
      // Uma ocorrência está num posto por vez; o `seen` só protege de uma troca no meio.
      const seen = new Set<string>();
      const items = all
        .flatMap((res) => res.items.map((item) => ({ ...item, stationName: res.stationName })))
        .filter((item) => !seen.has(item.occurrenceId) && Boolean(seen.add(item.occurrenceId)))
        // A mesma ordem de uma fila só (o ORDER BY da API).
        .toSorted(compareQueueRows(sort));
      return { stationName: 'Todas as secretarias', total: items.length, items };
    },
    enabled: stationId !== null,
    placeholderData: keepPreviousData,
  });

  const categories = useMemo(() => {
    const byId = new Map<string, string>();
    for (const row of queue.data?.items ?? []) byId.set(row.categoryId, row.categoryName);
    return [...byId]
      .map(([id, name]) => ({ id, name }))
      .toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR'));
  }, [queue.data]);

  const categoryName = categories.find((item) => item.id === categoryId)?.name;
  const data = queue.data;
  const allRows: QueueRow[] = data?.items ?? [];
  // A busca filtra a fila já carregada (vem inteira, até 200 por secretaria; A324).
  const rows = term.trim() ? allRows.filter((row) => matchesQueueSearch(row, term)) : allRows;
  // Marcas e resumo contam a fila inteira: a busca só esconde linhas, não muda o atraso. A fila
  // pode vir em outra ordem (#49): as atrasadas vão pelo prazo, e a primeira é a mais vencida.
  const bandOf = queueBands(
    allRows,
    (row) => row.occurrenceId,
    (row) => row.stepDueAt,
    now,
  );
  const lateRows = allRows.filter((row) => bandOf(row) !== 'none').toSorted(byDue);
  const late = lateSummary(lateRows.length, lateRows[0]?.stepDueAt ?? null, now);
  // Na versão curta, o tamanho da fila vem junto ("3 de 13 atrasadas"): só as atrasadas
  // escondiam que havia outras 10 esperando.
  const lateShort = lateSummary(lateRows.length, lateRows[0]?.stepDueAt ?? null, now, {
    total: data?.total,
  });
  const lateCompact = lateSummary(lateRows.length, lateRows[0]?.stepDueAt ?? null, now, {
    compact: true,
    total: data?.total,
  });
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

  const activeFilters = [stepType !== null, categoryId !== null].filter(Boolean).length;

  return (
    <div className={styles.page}>
      <p role="status" className={styles.srOnly}>
        {announcement}
      </p>
      <TopBar
        title="Minha fila"
        tabs={
          <QueueTabs
            countsOverride={
              stations.length > 1 && !showAll && stationId && totals.has(stationId)
                ? { stationQueue: totals.get(stationId) }
                : undefined
            }
          />
        }
        // No celular, os filtros recolhem num botão: abertos, o cabeçalho fixo tomava metade da
        // tela. A secretaria já aparece no subtítulo; só "Onde está" e Categoria contam.
        activeFilters={activeFilters}
        activeSummary={filterSummary([
          stepType && STEP_WHERE_LABELS[stepType],
          categoryId && categoryName,
        ])}
        // No celular baixo, a versão curta: as atrasadas e, com uma secretaria escolhida entre
        // várias, o nome dela (o subtítulo inteiro, que o dizia, some ali), com as atrasadas na
        // forma compacta para caber em 360.
        subtitleShort={
          data && late
            ? stations.length > 1 && !showAll
              ? `${data.stationName} · ${lateCompact}`
              : lateShort
            : undefined
        }
        subtitle={
          data
            ? subtitle(
                data.stationName,
                data.total,
                stations.length > 1 && !showAll ? allTotal : null,
                late,
                describeQueueSort(sort),
                data.items.filter((item) => item.stepType === 'field').length,
              )
            : showAll
              ? 'Todas as secretarias'
              : selectedStation
                ? selectedStation.name
                : 'Nenhuma secretaria vinculada à sua conta'
        }
        actions={
          <>
            <QueueSearch value={term} onChange={setTerm} />
            <Link to="/mapa" className={styles.mapLink}>
              <MapIcon size={16} aria-hidden="true" />
              Ver no mapa
            </Link>
          </>
        }
        filters={
          stations.length > 0 ? (
            <>
              <FilterSelect
                name="Secretaria"
                valueLabel={showAll ? 'todas' : (selectedStation?.name ?? 'Selecione')}
                value={stationId ?? ''}
                options={[
                  ...(stations.length > 1
                    ? [
                        {
                          value: ALL_STATIONS,
                          label:
                            allTotal !== null
                              ? `Todas as secretarias · ${allTotal}`
                              : 'Todas as secretarias',
                        },
                      ]
                    : []),
                  ...stations.map((s) => ({
                    value: s.id,
                    label: totals.has(s.id) ? `${s.name} · ${totals.get(s.id)}` : s.name,
                  })),
                ]}
                onChange={(value) => update({ stationId: value, categoryId: null })}
              />
              <FilterSelect
                // Na língua do gestor: com a prefeitura (etapa de análise) ou com a equipe na rua.
                name="Onde está"
                valueLabel={stepType ? STEP_WHERE_LABELS[stepType] : ALL}
                value={stepType ?? ALL}
                options={[
                  { value: ALL, label: ALL },
                  { value: 'review', label: STEP_WHERE_LABELS.review },
                  { value: 'field', label: STEP_WHERE_LABELS.field },
                ]}
                onChange={(value) =>
                  update({ stepType: value === ALL ? null : (value as 'review' | 'field') })
                }
              />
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
              {activeFilters > 0 ? (
                // A secretaria é o recorte da fila, não um filtro: fica como está.
                <ClearFiltersButton onClick={() => update({ stepType: null, categoryId: null })} />
              ) : null}
            </>
          ) : undefined
        }
      />

      <div className={styles.area}>
        <div className={styles.content}>
          {stations.length === 0 ? (
            <p className={styles.state}>
              Você não tem secretarias vinculadas. Fale com o administrador da prefeitura.
            </p>
          ) : null}
          {error ? <LoadError message={error} onRetry={() => void queue.refetch()} /> : null}
          {data && allRows.length > 0 && rows.length === 0 ? (
            <div className={styles.state}>
              <p>Nenhuma ocorrência da fila com “{term.trim()}”.</p>
              <p>
                Busque pelo número do protocolo (7 ou 2026-000007) ou por um trecho do endereço.
              </p>
            </div>
          ) : null}
          {data && allRows.length === 0 ? (
            <EmptyQueue
              current="stationQueue"
              text={
                showAll
                  ? 'Nenhuma ocorrência na fila das suas secretarias.'
                  : 'Nenhuma ocorrência na fila desta secretaria.'
              }
            />
          ) : null}

          {/* Com a gaveta aberta ao lado, cartões: as colunas não cabem no que sobra. */}
          {rows.length > 0 ? (
            <div
              className={
                occurrenceId ? `${styles.tableWrap} ${styles.cards} ${own.cards}` : styles.tableWrap
              }
            >
              <table className={styles.table}>
                <colgroup>
                  <col className={own.colOccurrence} />
                  <col className={`${own.colStep} ${own.stepCol}`} />
                  <col className={`${own.placeCol} ${styles.besideHide}`} />
                  <col className={own.colDue} />
                  <col className={own.colAction} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col" aria-sort={ariaSort(sort, 'opened')}>
                      <SortHeader
                        label="Ocorrência"
                        sortName="abertura"
                        column="opened"
                        choice={sort}
                        onSort={sortBy}
                      />
                    </th>
                    <th scope="col" className={own.stepCol} aria-sort={ariaSort(sort, 'stage')}>
                      <SortHeader
                        label="Etapa atual"
                        sortName="etapa atual"
                        column="stage"
                        choice={sort}
                        onSort={sortBy}
                      />
                    </th>
                    <th scope="col" className={`${own.placeCol} ${styles.besideHide}`}>
                      Local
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
                    <th scope="col">
                      <span className={styles.srOnly}>Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const selected = row.occurrenceId === occurrenceId;
                    return (
                      <tr
                        key={row.occurrenceId}
                        className={styles.row}
                        data-selected={selected}
                        aria-current={selected || undefined}
                        data-row-id={row.occurrenceId}
                        // O clique abre a tela cheia; J/K seguem abrindo a prévia ao lado (#47).
                        onClick={() => openPage(row.occurrenceId, row.protocol)}
                      >
                        <td>
                          <div className={styles.request}>
                            <CategorySquare
                              icon={row.icon ?? 'circle-ellipsis'}
                              iconGroup={row.iconGroup}
                              size={36}
                            />
                            <div className={styles.requestText}>
                              <span className={styles.titleLine}>
                                <strong>{row.categoryName}</strong>
                                {row.hasRisk ? <RiskBadge size="sm" /> : null}
                              </span>
                              <span className={own.meta}>
                                <span className={styles.protocol}>{row.protocol}</span>
                                <span className={own.reports}>
                                  <Users size={12} aria-hidden="true" />
                                  {row.requestCount === 1
                                    ? '1 relato'
                                    : `${row.requestCount} relatos`}
                                </span>
                                {/* Abertura: o primeiro relato da ocorrência (#49). */}
                                <time className={own.opened} dateTime={row.openedAt}>
                                  {formatOpened(new Date(row.openedAt), now)}
                                </time>
                              </span>
                              {/* Tablet estreito (768–1023): o Local sai da coluna e vem aqui,
                                  com espaço para o endereço não quebrar palavra por linha. */}
                              <span
                                className={`${styles.muted} ${own.inlinePlace}`}
                                title={row.address ?? undefined}
                              >
                                {row.address ?? 'Sem endereço'}
                                {row.stationName ? (
                                  <span className={own.placeDept}>
                                    {` · Secretaria: ${row.stationName}`}
                                  </span>
                                ) : null}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td className={own.stepCol}>
                          {/* Duas linhas no máximo: a etapa e, embaixo, a situação e a equipe. */}
                          <div className={own.stage}>
                            <strong>{row.stepName}</strong>
                            {stageDetail(row) ? (
                              // Situação e equipe inteiras: em coluna estreita, a equipe desce
                              // para a linha de baixo em vez de sumir nas reticências.
                              <span className={`${styles.muted} ${own.sub}`}>
                                {stageDetail(row)!.map((part, index) => (
                                  <Fragment key={part}>
                                    {index > 0 ? ' · ' : null}
                                    <span className={own.part}>{part}</span>
                                  </Fragment>
                                ))}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className={`${own.placeCol} ${styles.besideHide}`}>
                          {/* Em todas as secretarias, a secretaria fica sob o local: a etapa não encurta. */}
                          <div className={own.stage}>
                            {row.address ?? <span className={styles.muted}>Sem endereço</span>}
                            {row.stationName ? (
                              <span className={`${styles.muted} ${own.sub}`}>
                                Secretaria: {row.stationName}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          {/* Prazo e permanência juntos: o prazo em cima, o tempo na etapa embaixo. */}
                          <div className={own.stage}>
                            {row.stepDueAt ? (
                              // Pelo prazo mais próximo, as mais atrasadas já estão no topo (A304);
                              // em qualquer outra ordem, o selo as aponta (#49).
                              <LateText
                                band={bandOf(row)}
                                marker={!(sort.sort === 'due' && sort.order === 'asc')}
                              >
                                {deadlineFor(
                                  row.activeWorkOrder?.status,
                                  deadlineTag(row.stepDueAt, now),
                                )}
                              </LateText>
                            ) : (
                              <span>Sem prazo</span>
                            )}
                            {/* Só no prazo: atrasada, o atraso já diz a urgência (A304). */}
                            {bandOf(row) === 'none' ? (
                              <span className={`${styles.muted} ${own.sub}`}>
                                na etapa {formatElapsed(new Date(row.enteredAt), now)}
                              </span>
                            ) : null}
                          </div>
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
          ) : null}
          {rows.length > 0 ? (
            <p className={styles.footer}>
              Mostrando {rows.length} de{' '}
              {term.trim() ? allRows.length : (data?.total ?? rows.length)}
              <span className={styles.shortcuts}>
                <kbd>J</kbd> próxima · <kbd>K</kbd> anterior · <kbd>Esc</kbd> fecha o painel
              </span>
            </p>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} beside />
      </div>
    </div>
  );
}
