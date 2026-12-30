import { Search } from 'lucide-react';
import { ApiError } from '@alocidadao/api-client';
import {
  MAP_PERIODS,
  REQUEST_STATUS_LABELS,
  REQUEST_STATUSES,
  REQUESTS_PAGE_SIZE,
  type MapPeriod,
  type RequestRow,
  type RequestStatus,
} from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import { useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatDate } from '../format/date';
import { knownNeighborhood, neighborhoodOrNull, periodLabel, periodPhrase } from '../map/map-query';
import { ClearFiltersButton, FilterSelect, NeighborhoodFilter } from '../map/MapFilters';
import { useNeighborhoods } from '../map/use-neighborhoods';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useOpenOccurrencePage } from '../occurrence/occurrence-page';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Badge } from '../ui/Badge';
import { RiskBadge } from '../ui/RiskBadge';
import { Button } from '../ui/Button';
import { statusTone } from '../ui/status-tone';
import { CategorySquare } from '../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { TopBar } from '../ui/TopBar';
import { LoadError } from '../ui/LoadError';
import { emptySearchText } from '../map/search-text';
import { CardMeta } from '../ui/CardMeta';
import styles from './Lists.module.css';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ShortcutsHint } from '../ui/ShortcutsHint';
import { filterSummary, neighborhoodLabel } from '../ui/filter-summary';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';
// Todo o período, como o mapa: "Todos os relatos" não esconde os antigos.
const DEFAULT_DAYS: MapPeriod = null;
const SEARCH_DEBOUNCE_MS = 300;

/** Valor de `?periodo=` (o padrão não vai para a URL), como no mapa. */
const PERIOD_PARAM: Record<string, MapPeriod> = { '7': 7, '30': 30, '90': 90, todo: null };

function periodParam(days: MapPeriod): string {
  return days === null ? 'todo' : String(days);
}

function subtitle(total: number, days: MapPeriod): string {
  const count = total === 1 ? '1 relato' : `${total} relatos`;
  return `${count} · ${periodPhrase(days)}`;
}

const columns: DataTableColumn<RequestRow>[] = [
  {
    key: 'protocol',
    beside: true,
    // No cartão, o protocolo vai para a linha de apoio e a categoria (com ícone) vira o título.
    cardHide: true,
    header: 'Protocolo',
    width: 150,
    render: (row) => <span className={styles.name}>{row.protocol}</span>,
  },
  {
    key: 'category',
    beside: true,
    header: 'Atividade',
    width: 250,
    render: (row) => (
      <div className={styles.cell}>
        <CategorySquare icon={row.icon ?? 'circle-ellipsis'} iconGroup={row.iconGroup} size={32} />
        <span className={styles.name}>{row.categoryName}</span>
        {/* Relato cancelado não leva o selo: a mesma regra do risco da ocorrência (#11). */}
        {row.hasRisk && row.status !== 'cancelled' ? <RiskBadge size="sm" /> : null}
      </div>
    ),
  },
  {
    key: 'place',
    header: 'Local',
    width: 280,
    cardHide: true,
    render: (row) => row.address ?? '—',
  },
  {
    key: 'status',
    beside: true,
    cardHide: true,
    header: 'Status para o cidadão',
    width: 200,
    render: (row) => (
      <Badge tone={statusTone(row.status)}>{REQUEST_STATUS_LABELS[row.status]}</Badge>
    ),
  },
  {
    key: 'createdAt',
    // "Aberta em" repetia o selo "Aberta" no cartão do celular.
    header: 'Data do relato',
    width: 130,
    // Sai no tablet (768–1279) para a tabela caber sem a coluna presa cobrir o Status.
    secondary: true,
    cardHide: true,
    render: (row) => <span className={styles.muted}>{formatDate(new Date(row.createdAt))}</span>,
  },
];

/**
 * Cartão (celular e ao lado da gaveta): sem três rótulos de "Local:", "Status…" e "Data…"; o
 * "Local:" ficava sozinho quando o endereço quebrava. Uma linha de apoio que pode quebrar.
 */
function requestCardMeta(row: RequestRow) {
  return (
    <CardMeta
      wrap
      items={[
        <Badge key="status" tone={statusTone(row.status)}>
          {REQUEST_STATUS_LABELS[row.status]}
        </Badge>,
        row.protocol,
        row.address,
        formatDate(new Date(row.createdAt)),
      ]}
    />
  );
}

/** W · Todas as solicitações: lista paginada com filtros na URL e a gaveta do ponto. */
/** O vazio diz o que o deixou vazio: a busca, os filtros ou os dois. */
function emptyText(term: string, filtered: boolean): string {
  if (term && filtered) return `Nenhum relato para “${term}” com estes filtros.`;
  if (term) return `Nenhum relato para “${term}”.`;
  if (filtered) return 'Nenhum relato com estes filtros.';
  return 'Nenhum relato registrado ainda.';
}

export function RequestsPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const openPage = useOpenOccurrencePage();

  const statusParam = params.get('status');
  const status = REQUEST_STATUSES.find((item) => item === statusParam) ?? null;
  const rawCategory = params.get('categoria');
  const categoryId = rawCategory && UUID.test(rawCategory) ? rawCategory : null;
  const neighborhoods = useNeighborhoods();
  // Bairro fora da lista da prefeitura (ou prefeitura sem bairros): o `?bairro=` é ignorado.
  const neighborhood = knownNeighborhood(
    neighborhoodOrNull(params.get('bairro')),
    neighborhoods.items,
  );
  const rawPeriod = params.get('periodo');
  const days: MapPeriod =
    rawPeriod !== null && rawPeriod in PERIOD_PARAM
      ? (PERIOD_PARAM[rawPeriod] as MapPeriod)
      : DEFAULT_DAYS;
  const term = params.get('q') ?? '';
  const rawPage = params.get('pagina');
  const page = rawPage && /^\d+$/.test(rawPage) && Number(rawPage) >= 1 ? Number(rawPage) : 1;
  const occurrenceParam = params.get('ocorrencia');

  /** Muda parâmetros da URL; trocar um filtro volta à página 1. */
  function update(
    patch: Partial<{
      status: RequestStatus | null;
      categoryId: string | null;
      neighborhood: string | null;
      days: MapPeriod;
      q: string;
      page: number;
      occurrenceId: string;
    }>,
  ) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        const set = (key: string, value: string | null) => {
          if (value) search.set(key, value);
          else search.delete(key);
        };
        if ('status' in patch) set('status', patch.status ?? null);
        if ('categoryId' in patch) set('categoria', patch.categoryId ?? null);
        if ('neighborhood' in patch) set('bairro', patch.neighborhood ?? null);
        if ('days' in patch)
          set('periodo', patch.days === DEFAULT_DAYS ? null : periodParam(patch.days ?? null));
        if ('q' in patch) set('q', patch.q ?? null);
        if ('occurrenceId' in patch) set('ocorrencia', patch.occurrenceId ?? null);
        if ('page' in patch)
          set('pagina', patch.page && patch.page > 1 ? String(patch.page) : null);
        else if (!('occurrenceId' in patch)) search.delete('pagina');
        return search;
      },
      { replace: true },
    );
  }

  // Texto da busca: vai para a URL depois de uma pausa na digitação.
  const [text, setText] = useState(term);
  useEffect(() => {
    const trimmed = text.trim();
    if (trimmed === term) return;
    const timer = setTimeout(() => update({ q: trimmed }), SEARCH_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  });

  function fetchList(category: string | null, pageNumber: number) {
    return session.withAuth(() =>
      api.panelRequests(tenantId, {
        ...(status ? { status } : {}),
        ...(category ? { categoryId: category } : {}),
        ...(neighborhood ? { neighborhood } : {}),
        days,
        q: term,
        page: pageNumber,
      }),
    );
  }

  // A chave começa com 'requests': as ações do painel invalidam esse prefixo.
  const list = useQuery({
    queryKey: ['requests', tenantId, status, categoryId, neighborhood, days, term, page],
    queryFn: () => fetchList(categoryId, page),
    enabled: !neighborhoods.isPending,
    placeholderData: keepPreviousData,
  });
  // Opções de categoria: as do alcance, vindas da rota própria.
  const optionsQuery = useQuery({
    queryKey: ['category-options', tenantId],
    queryFn: () => session.withAuth(() => api.panelCategoryOptions(tenantId)),
    staleTime: 60_000,
  });
  const categories = optionsQuery.data?.items ?? [];
  const categoryName = categories.find((item) => item.id === categoryId)?.name;

  const data = list.data;
  const rows = data?.items ?? [];
  useRowShortcuts([...new Set(rows.map((row) => row.occurrenceId))], occurrenceParam, (id) =>
    update({ occurrenceId: id }),
  );
  const total = data?.total ?? 0;
  const from = (page - 1) * REQUESTS_PAGE_SIZE + 1;
  const to = from + rows.length - 1;
  // `?pagina=` além da última: volta para a última página.
  const lastPage = Math.max(1, Math.ceil(total / REQUESTS_PAGE_SIZE));
  const beyondLast = Boolean(data) && !list.isPlaceholderData && total > 0 && page > lastPage;
  // Trocar de página pelos botões leva ao começo da lista nova: sem isso, quem clicou em
  // "Próxima" seguia vendo o fim da página e só o "51–100 de 180" mudava. O foco vai junto,
  // e o leitor de tela anuncia a página.
  const resultsRef = useRef<HTMLElement>(null);
  const pagedTo = useRef<number | null>(null);
  useEffect(() => {
    if (pagedTo.current !== page) return;
    pagedTo.current = null;
    resultsRef.current?.focus({ preventScroll: true });
    resultsRef.current?.scrollIntoView?.({ block: 'start' });
  });
  function goToPage(next: number) {
    pagedTo.current = next;
    update({ page: next });
  }

  useEffect(() => {
    if (beyondLast) update({ page: lastPage });
  });
  const error = list.error
    ? list.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  /** Saída do vazio: volta à lista inteira, sem busca nem filtros. */
  function clearAll() {
    setText('');
    update({ status: null, categoryId: null, neighborhood: null, days: DEFAULT_DAYS, q: '' });
  }

  const activeFilters = [
    status !== null,
    categoryId !== null,
    neighborhood !== null,
    days !== DEFAULT_DAYS,
  ].filter(Boolean).length;

  return (
    <div className={styles.page}>
      <TopBar
        title="Todos os relatos"
        subtitle={data ? subtitle(data.total, days) : undefined}
        // A busca fica à vista, na linha do título, como no Mapa: no celular, quem atende uma
        // ligação procura o protocolo sem abrir os filtros.
        actions={
          <div className={styles.search}>
            <Search size={16} aria-hidden="true" className={styles.searchIcon} />
            <input
              type="search"
              aria-label="Buscar endereço ou protocolo"
              placeholder="Buscar endereço ou protocolo"
              className={styles.searchInput}
              value={text}
              onChange={(event) => setText(event.target.value)}
            />
          </div>
        }
        // No celular, os filtros recolhem num botão "Filtros (n)", como no Mapa.
        activeFilters={activeFilters}
        activeSummary={filterSummary([
          status && REQUEST_STATUS_LABELS[status],
          categoryId && categoryName,
          neighborhood && neighborhoodLabel(neighborhood),
          days !== DEFAULT_DAYS && periodPhrase(days),
        ])}
        filters={
          <>
            <FilterSelect
              name="Status"
              valueLabel={status ? REQUEST_STATUS_LABELS[status] : 'todos'}
              value={status ?? ALL}
              options={[
                { value: ALL, label: 'todos' },
                ...REQUEST_STATUSES.map((item) => ({
                  value: item,
                  label: REQUEST_STATUS_LABELS[item],
                })),
              ]}
              onChange={(value) =>
                update({ status: REQUEST_STATUSES.find((item) => item === value) ?? null })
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
            {neighborhoods.enabled ? (
              <NeighborhoodFilter
                neighborhoods={neighborhoods.items}
                value={neighborhood}
                onChange={(value) => update({ neighborhood: value })}
              />
            ) : null}
            <FilterSelect
              name="Período"
              valueLabel={periodLabel(days)}
              value={periodParam(days)}
              options={MAP_PERIODS.map((item) => ({
                value: periodParam(item),
                label: periodLabel(item),
              }))}
              onChange={(value) => update({ days: PERIOD_PARAM[value] ?? DEFAULT_DAYS })}
            />
            {activeFilters > 0 ? (
              // A busca tem o próprio campo: limpar filtros não apaga o termo digitado.
              <ClearFiltersButton
                onClick={() =>
                  update({ status: null, categoryId: null, neighborhood: null, days: DEFAULT_DAYS })
                }
              />
            ) : null}
          </>
        }
      />
      <div className={styles.area}>
        <div className={styles.content}>
          {/* Região viva da busca, como a do mapa: o leitor de tela ouve o que ela achou. */}
          <span role="status" className={styles.srOnly}>
            {term && data && !list.isPlaceholderData
              ? total === 0
                ? 'Nenhum relato encontrado.'
                : total === 1
                  ? '1 relato encontrado.'
                  : `${total} relatos encontrados.`
              : ''}
          </span>
          {error ? <LoadError message={error} onRetry={() => void list.refetch()} /> : null}
          {data && rows.length === 0 && !beyondLast ? (
            <div className={styles.emptyResult}>
              <p className={styles.state}>
                {emptyText(term, activeFilters > 0)}
                {/* A mesma dica da busca do mapa: o formato que a busca aceita. */}
                {/* Com filtro, quem pode ter esvaziado a lista é o filtro: a dica do formato
                    culparia o número. */}
                {term && activeFilters === 0 ? (
                  <span className={styles.stateHelp}>{emptySearchText(term).help}</span>
                ) : null}
              </p>
              {term || activeFilters > 0 ? (
                <Button variant="secondary" size="sm" onClick={clearAll}>
                  {term && activeFilters > 0
                    ? 'Limpar busca e filtros'
                    : term
                      ? 'Limpar busca'
                      : 'Limpar filtros'}
                </Button>
              ) : null}
            </div>
          ) : null}
          {rows.length > 0 ? (
            <section
              ref={resultsRef}
              tabIndex={-1}
              aria-label={`Relatos, página ${page} de ${lastPage}`}
              className={styles.results}
            >
              <DataTable
                // Com a gaveta aberta ao lado, cartões: as colunas não cabem no que sobra.
                cards={Boolean(occurrenceParam)}
                columns={columns}
                rows={rows}
                rowKey={(row) => row.requestId}
                rowLabel={(row) => `Abrir ${row.protocol}`}
                isSelected={(row) => row.occurrenceId === occurrenceParam}
                rowId={(row) => row.occurrenceId}
                // O clique abre a tela cheia, com espaço para as fotos e as ações (#47).
                onRowClick={(row) => openPage(row.occurrenceId, row.protocol)}
                cardMeta={requestCardMeta}
              />
              <div className={styles.footer}>
                <span>
                  {from}–{to} de {total}
                </span>
                <ShortcutsHint />
                <div className={styles.pager}>
                  <button
                    type="button"
                    className={styles.pagerButton}
                    disabled={page <= 1}
                    onClick={() => goToPage(page - 1)}
                  >
                    Anterior
                  </button>
                  <button
                    type="button"
                    className={styles.pagerButton}
                    disabled={to >= total}
                    onClick={() => goToPage(page + 1)}
                  >
                    Próxima
                  </button>
                </div>
              </div>
            </section>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} beside />
      </div>
    </div>
  );
}
