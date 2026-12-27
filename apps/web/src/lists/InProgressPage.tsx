import {
  deadlineTag,
  ACTIVE_WORK_ORDER_STATUSES,
  WORK_ORDER_STATUS_LABELS,
  type InProgressRow,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import { ApiError } from '@alocidadao/api-client';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsed } from '../format/elapsed';
import { useNow } from '../format/use-now';
import { ClearFiltersButton, FilterSelect, NeighborhoodFilter } from '../map/MapFilters';
import { knownNeighborhood, neighborhoodOrNull } from '../map/map-query';
import { useNeighborhoods } from '../map/use-neighborhoods';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Badge } from '../ui/Badge';
import { CardMeta } from '../ui/CardMeta';
import { queueBands } from '../ui/late-band';
import { deadlineFor } from '../format/owned-deadline';
import { LateText } from '../ui/LateText';
import { CategorySquare } from '../ui/CategorySquare';
import { DataTable, type DataTableColumn } from '../ui/DataTable';
import { workOrderTone } from '../ui/status-tone';
import { TopBar } from '../ui/TopBar';
import { LoadError } from '../ui/LoadError';
import styles from './Lists.module.css';
import { matchesQueueSearch } from './queue-search';
import { QueueSearch } from './QueueSearch';
import { useRowShortcuts } from '../ui/use-row-shortcuts';
import { ShortcutsHint } from '../ui/ShortcutsHint';
import { filterSummary, neighborhoodLabel } from '../ui/filter-summary';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';

function subtitle(total: number): string {
  return total === 1 ? '1 ocorrência em atendimento' : `${total} ocorrências em atendimento`;
}

/** W · Em atendimento: ocorrências com atividade ativa, pelo prazo, com a gaveta do ponto. */
/** Cartão do celular: endereço e equipe numa linha de apoio, sem "Local:" e "Equipe:". */
const inProgressCardMeta = (row: InProgressRow) => <CardMeta items={[row.address, row.teamName]} />;

export function InProgressPage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const rawCategory = params.get('categoria');
  const categoryId = rawCategory && UUID.test(rawCategory) ? rawCategory : null;
  const rawStatus = params.get('atividade');
  const workOrderStatus = ACTIVE_WORK_ORDER_STATUSES.find((status) => status === rawStatus) ?? null;
  const occurrenceId = params.get('ocorrencia');
  const neighborhoods = useNeighborhoods();
  // Bairro fora da lista da prefeitura (ou prefeitura sem bairros): o `?bairro=` é ignorado.
  const neighborhood = knownNeighborhood(
    neighborhoodOrNull(params.get('bairro')),
    neighborhoods.items,
  );
  const now = useNow();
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

  function update(patch: {
    categoryId?: string | null;
    neighborhood?: string | null;
    workOrderStatus?: WorkOrderStatus | null;
  }) {
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        if ('categoryId' in patch) {
          if (patch.categoryId) search.set('categoria', patch.categoryId);
          else search.delete('categoria');
        }
        if ('neighborhood' in patch) {
          if (patch.neighborhood) search.set('bairro', patch.neighborhood);
          else search.delete('bairro');
        }
        if ('workOrderStatus' in patch) {
          if (patch.workOrderStatus) search.set('atividade', patch.workOrderStatus);
          else search.delete('atividade');
        }
        return search;
      },
      { replace: true },
    );
  }

  function fetchList(category: string | null) {
    return session.withAuth(() =>
      api.panelInProgress(tenantId, {
        ...(category ? { categoryId: category } : {}),
        ...(neighborhood ? { neighborhood } : {}),
        ...(workOrderStatus ? { workOrderStatus } : {}),
      }),
    );
  }

  // A chave começa com 'in-progress': as ações do painel invalidam esse prefixo.
  const list = useQuery({
    queryKey: ['in-progress', tenantId, categoryId, neighborhood, workOrderStatus],
    queryFn: () => fetchList(categoryId),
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
  const allRows = data?.items ?? [];
  // A busca filtra o que já veio (a fila vem inteira, até 200): sem ida ao servidor (A324).
  const rows = term.trim() ? allRows.filter((row) => matchesQueueSearch(row, term)) : allRows;
  // J/K como na Triagem e na fila: abre a próxima e a anterior sem tirar a mão do teclado.
  useRowShortcuts(
    rows.map((row) => row.occurrenceId),
    occurrenceId,
    (id) =>
      setParams(
        (previous) => {
          const search = new URLSearchParams(previous);
          search.set('ocorrencia', id);
          return search;
        },
        { replace: true },
      ),
  );
  const bandOf = queueBands(
    allRows,
    (row) => row.occurrenceId,
    (row) => row.dueAt,
    now,
  );
  const error = list.error
    ? list.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  const columns: DataTableColumn<InProgressRow>[] = [
    {
      key: 'occurrence',
      beside: true,
      header: 'Ocorrência',
      width: 200,
      // Ao lado da gaveta, a Ocorrência fica com a sobra: com a fatia de 200, o endereço
      // quebrava em pedaços (A254).
      besideWidth: 290,
      render: (row) => (
        <div className={styles.cell}>
          <CategorySquare
            icon={row.icon ?? 'circle-ellipsis'}
            iconGroup={row.iconGroup}
            size={36}
          />
          <div className={styles.cellText}>
            <strong>{row.categoryName}</strong>
            <span className={styles.protocol}>{row.protocol}</span>
            {/* Tabela compacta ao lado da gaveta (1280+): a coluna Local sai e o endereço vem
                aqui, numa linha só, como na fila e na Triagem. */}
            {occurrenceId && row.address ? (
              <span className={styles.inlineAddress} title={row.address}>
                {row.address}
              </span>
            ) : null}
          </div>
        </div>
      ),
    },
    {
      key: 'place',
      header: 'Local',
      width: 200,
      // No cartão, endereço e equipe vão numa linha de apoio sob o título (sem "Local:").
      cardHide: true,
      render: (row) => row.address ?? '—',
    },
    {
      key: 'team',
      header: 'Equipe',
      width: 160,
      cardHide: true,
      // No tablet sai da tabela e aparece embaixo da Atividade.
      secondary: true,
      render: (row) => <span className={styles.muted}>{row.teamName}</span>,
    },
    {
      key: 'activity',
      // Ao lado da gaveta só a partir de 1440: a 1280, o texto do prazo já diz a situação
      // ("Revisão atrasada", "Decisão atrasada") e o "Abrir" precisa do espaço.
      beside: 'wide',
      header: 'Atividade',
      cardLabel: false,
      // Cabe o selo mais longo ("Aguardando revisão") a 820, sem invadir o Prazo.
      width: 210,
      besideWidth: 160,
      render: (row) => (
        <div className={styles.activity}>
          <Badge tone={workOrderTone(row.workOrderStatus)}>
            {WORK_ORDER_STATUS_LABELS[row.workOrderStatus]}
          </Badge>
          {/* No tablet, a coluna Equipe sai e a equipe vem aqui; no cartão (gaveta aberta), a
              Equipe tem linha própria e a cópia sobraria. */}
          {occurrenceId ? null : <span className={styles.tabletOnly}>{row.teamName}</span>}
          {/* Parada de roteiro (#13): o gestor vê na lista que a atividade anda com a rota. */}
          {row.route ? (
            <span className={styles.routeStop} title={row.route.name}>
              <CardMeta
                items={[`Parada ${row.route.stopNumber} de ${row.route.stopCount}`, row.route.name]}
              />
            </span>
          ) : null}
        </div>
      ),
    },
    {
      key: 'due',
      beside: true,
      header: 'Prazo',
      cardLabel: false,
      stacked: true,
      // O prazo em cima e, embaixo, desde quando está em atendimento, em todas as larguras (como a
      // Fila faz com "na etapa há"): uma coluna a menos, e Local e Equipe deixam de quebrar.
      width: 240,
      besideWidth: 210,
      render: (row) => (
        <div className={styles.activity}>
          {row.dueAt ? (
            // Aguardando revisão ou impedida, o prazo é da decisão do painel, não da equipe.
            <LateText band={bandOf(row)} marker={false}>
              {deadlineFor(row.workOrderStatus, deadlineTag(row.dueAt, now))}
            </LateText>
          ) : (
            <span>Sem prazo</span>
          )}
          {/* Atrasada, o atraso já diz a urgência e "em atendimento há" repetia quase o mesmo
              número (A304): a permanência só aparece para as que estão no prazo. */}
          {bandOf(row) === 'none' ? (
            <span className={styles.elapsed}>
              em atendimento {formatElapsed(new Date(row.statusSince), now)}
            </span>
          ) : null}
        </div>
      ),
    },
  ];

  const activeFilters = [
    categoryId !== null,
    neighborhood !== null,
    workOrderStatus !== null,
  ].filter(Boolean).length;

  return (
    <div className={styles.page}>
      <TopBar
        title="Em atendimento"
        subtitle={data ? subtitle(data.total) : undefined}
        actions={<QueueSearch value={term} onChange={setTerm} />}
        // No celular, os filtros recolhem num botão "Filtros (n)", como no Mapa.
        activeFilters={activeFilters}
        activeSummary={filterSummary([
          categoryId && categoryName,
          neighborhood && neighborhoodLabel(neighborhood),
          workOrderStatus && WORK_ORDER_STATUS_LABELS[workOrderStatus],
        ])}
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
            {neighborhoods.enabled ? (
              <NeighborhoodFilter
                neighborhoods={neighborhoods.items}
                value={neighborhood}
                onChange={(value) => update({ neighborhood: value })}
              />
            ) : null}
            <FilterSelect
              name="Atividade"
              valueLabel={workOrderStatus ? WORK_ORDER_STATUS_LABELS[workOrderStatus] : ALL}
              value={workOrderStatus ?? ALL}
              options={[
                { value: ALL, label: ALL },
                ...ACTIVE_WORK_ORDER_STATUSES.map((status) => ({
                  value: status,
                  label: WORK_ORDER_STATUS_LABELS[status],
                })),
              ]}
              onChange={(value) =>
                update({
                  workOrderStatus:
                    ACTIVE_WORK_ORDER_STATUSES.find((status) => status === value) ?? null,
                })
              }
            />
            {activeFilters > 0 ? (
              <ClearFiltersButton
                onClick={() =>
                  update({ categoryId: null, neighborhood: null, workOrderStatus: null })
                }
              />
            ) : null}
          </>
        }
      />
      <div className={styles.area}>
        <div className={styles.content}>
          {error ? <LoadError message={error} onRetry={() => void list.refetch()} /> : null}
          {data && allRows.length === 0 ? (
            <p className={styles.state}>Nenhuma ocorrência em atendimento.</p>
          ) : null}
          {data && allRows.length > 0 && rows.length === 0 ? (
            <div className={styles.state}>
              <p>Nenhuma ocorrência em atendimento com “{term.trim()}”.</p>
              <p className={styles.stateHelp}>
                Busque pelo número do protocolo (7 ou 2026-000007) ou por um trecho do endereço.
              </p>
            </div>
          ) : null}
          {rows.length > 0 ? (
            <>
              <DataTable
                // Com a gaveta aberta ao lado, cartões: as colunas não cabem no que sobra.
                cards={Boolean(occurrenceId)}
                columns={columns}
                rows={rows}
                rowKey={(row) => row.occurrenceId}
                rowLabel={(row) => `Abrir ${row.protocol}`}
                isSelected={(row) => row.occurrenceId === occurrenceId}
                cardMeta={inProgressCardMeta}
                onRowClick={(row) =>
                  setParams(
                    (previous) => {
                      const search = new URLSearchParams(previous);
                      search.set('ocorrencia', row.occurrenceId);
                      return search;
                    },
                    { replace: true },
                  )
                }
              />
              <p className={styles.footer}>
                Mostrando {rows.length} de{' '}
                {term.trim() ? allRows.length : (data?.total ?? rows.length)}
                <ShortcutsHint />
              </p>
            </>
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} beside />
      </div>
    </div>
  );
}
