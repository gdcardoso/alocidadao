import { ApiError } from '@alocidadao/api-client';
import {
  WORKFLOW_STEP_TYPE_LABELS,
  WORK_ORDER_STATUS_LABELS,
  deadlineTag,
  type StationQueueItem,
} from '@alocidadao/shared';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { CalendarClock, Map as MapIcon, Users } from 'lucide-react';
import { useMemo } from 'react';
import { Link, useSearchParams } from 'react-router';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { formatElapsedShort } from '../format/elapsed';
import { useNow } from '../format/use-now';
import { FilterSelect } from '../map/MapFilters';
import { OccurrenceDrawer } from '../occurrence/OccurrenceDrawer';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import styles from '../triage/TriagePage.module.css';
import { Badge } from '../ui/Badge';
import { CategorySquare } from '../ui/CategorySquare';
import { TopBar } from '../ui/TopBar';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ALL = 'todas';

function uuidOrNull(value: string | null): string | null {
  return value && UUID.test(value) ? value : null;
}

function stepTypeOrNull(value: string | null): 'review' | 'field' | null {
  return value === 'review' || value === 'field' ? value : null;
}

function subtitle(stationName: string, total: number): string {
  const countText =
    total === 1 ? '1 ocorrência aguardando ação' : `${total} ocorrências aguardando ação`;
  return `${stationName} · ${countText} · prazo mais próximo primeiro`;
}

function isOverdue(stepDueAt: string | null, now: Date): boolean {
  if (!stepDueAt) return false;
  return new Date(stepDueAt).getTime() < now.getTime();
}

/** Fila operacional de ocorrências no posto selecionado (Fase 3 · Workflow de Postos). */
export function StationQueuePage() {
  const { tenantId, context } = usePanel();
  const { session } = useSession();
  const [params, setParams] = useSearchParams();
  const requestedStationId = uuidOrNull(params.get('posto'));
  const categoryId = uuidOrNull(params.get('categoria'));
  const stepType = stepTypeOrNull(params.get('tipo'));
  const occurrenceId = uuidOrNull(params.get('ocorrencia'));
  const now = useNow();

  const stations = useMemo(
    () => context.departments.toSorted((a, b) => a.name.localeCompare(b.name, 'pt-BR')),
    [context.departments],
  );

  const stationId =
    (requestedStationId && stations.some((s) => s.id === requestedStationId)
      ? requestedStationId
      : stations[0]?.id) ?? null;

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
    setParams(search, { replace: true });
  }

  const queue = useQuery({
    queryKey: ['station-queue', tenantId, stationId, categoryId, stepType],
    queryFn: () =>
      session.withAuth(() =>
        api.panelStationQueue(tenantId, stationId!, {
          ...(categoryId ? { categoryId } : {}),
          ...(stepType ? { stepType } : {}),
        }),
      ),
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
  const rows: StationQueueItem[] = data?.items ?? [];
  const error = queue.error
    ? queue.error instanceof ApiError
      ? UNEXPECTED_ERROR_MESSAGE
      : NETWORK_ERROR_MESSAGE
    : null;

  return (
    <div className={styles.page}>
      <TopBar
        title="Fila do posto"
        subtitle={
          data
            ? subtitle(data.stationName, data.total)
            : selectedStation
              ? selectedStation.name
              : 'Nenhum posto vinculado à sua conta'
        }
        actions={
          <Link to="/mapa" className={styles.mapLink}>
            <MapIcon size={16} aria-hidden="true" />
            Ver no mapa
          </Link>
        }
        filters={
          stations.length > 0 ? (
            <>
              <FilterSelect
                name="Posto"
                valueLabel={selectedStation?.name ?? 'Selecione'}
                value={stationId ?? ''}
                options={stations.map((s) => ({ value: s.id, label: s.name }))}
                onChange={(value) => update({ stationId: value, categoryId: null })}
              />
              <FilterSelect
                name="Tipo"
                valueLabel={stepType ? WORKFLOW_STEP_TYPE_LABELS[stepType] : ALL}
                value={stepType ?? ALL}
                options={[
                  { value: ALL, label: ALL },
                  { value: 'review', label: 'Análise' },
                  { value: 'field', label: 'Campo' },
                ]}
                onChange={(value) =>
                  update({ stepType: value === ALL ? null : (value as 'review' | 'field') })
                }
              />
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
            </>
          ) : undefined
        }
      />

      <div className={styles.area}>
        <div className={styles.content}>
          {stations.length === 0 ? (
            <p className={styles.state}>
              Você não possui postos vinculados. Fale com o administrador da prefeitura.
            </p>
          ) : null}
          {error ? <p className={styles.state}>{error}</p> : null}
          {data && rows.length === 0 ? (
            <p className={styles.state}>Nenhuma ocorrência na fila deste posto. Tudo em dia.</p>
          ) : null}

          {rows.length > 0 ? (
            <div className={styles.tableWrap}>
              <table className={styles.table}>
                <colgroup>
                  <col style={{ width: 260 }} />
                  <col style={{ width: 220 }} />
                  <col style={{ width: 220 }} />
                  <col style={{ width: 150 }} />
                  <col style={{ width: 110 }} />
                  <col style={{ width: 100 }} />
                </colgroup>
                <thead>
                  <tr>
                    <th scope="col">Ocorrência</th>
                    <th scope="col">Etapa atual</th>
                    <th scope="col">Local</th>
                    <th scope="col">Prazo da etapa</th>
                    <th scope="col">Na etapa há</th>
                    <th scope="col">
                      <span className={styles.srOnly}>Ações</span>
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((row) => {
                    const late = isOverdue(row.stepDueAt, now);
                    const selected = row.occurrenceId === occurrenceId;
                    return (
                      <tr
                        key={row.occurrenceId}
                        className={selected ? styles.selected : undefined}
                        onClick={() => update({ occurrenceId: row.occurrenceId })}
                      >
                        <td>
                          <div className={styles.problem}>
                            <CategorySquare
                              icon={row.icon ?? 'circle-ellipsis'}
                              iconGroup={row.iconGroup}
                              size={36}
                            />
                            <div className={styles.problemText}>
                              <span className={styles.category}>{row.categoryName}</span>
                              <span className={styles.protocol}>
                                {row.protocol} ·{' '}
                                <Users size={12} aria-hidden="true" style={{ display: 'inline' }} />{' '}
                                {row.requestCount}
                              </span>
                            </div>
                          </div>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <strong>{row.stepName}</strong>
                            <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                              <Badge tone={row.stepType === 'field' ? 'warning' : 'primary'}>
                                {WORKFLOW_STEP_TYPE_LABELS[row.stepType]}
                              </Badge>
                              {row.activeWorkOrder ? (
                                <Badge tone="subtle">
                                  {row.activeWorkOrder.teamName} ·{' '}
                                  {WORK_ORDER_STATUS_LABELS[row.activeWorkOrder.status]}
                                </Badge>
                              ) : null}
                            </div>
                          </div>
                        </td>
                        <td>{row.address ?? 'Sem endereço'}</td>
                        <td>
                          {row.stepDueAt ? (
                            <Badge
                              tone={late ? 'danger' : 'subtle'}
                              icon={<CalendarClock size={14} />}
                            >
                              {deadlineTag(row.stepDueAt, now)}
                            </Badge>
                          ) : (
                            <span>Sem prazo</span>
                          )}
                        </td>
                        <td>{formatElapsedShort(new Date(row.enteredAt), now)}</td>
                        <td>
                          <button
                            type="button"
                            className={styles.open}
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
          ) : null}
        </div>
        <OccurrenceDrawer tenantId={tenantId} />
      </div>
    </div>
  );
}
