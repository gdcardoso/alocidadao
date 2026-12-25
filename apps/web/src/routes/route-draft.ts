import {
  ROUTE_MAX_STOPS,
  ROUTE_MIN_STOPS,
  ROUTE_NAME_MAX,
  suggestRouteOrder,
} from '@alocidadao/shared';
import type { TriageRow } from '@alocidadao/shared';
import { formatDayMonth } from '../format/date';

/** Nome sugerido: a categoria que mais aparece e a data ("Buraco na via · 24 dez"). */
export function suggestRouteName(
  rows: readonly Pick<TriageRow, 'categoryName'>[],
  now: Date,
): string {
  const counts = new Map<string, number>();
  for (const row of rows) counts.set(row.categoryName, (counts.get(row.categoryName) ?? 0) + 1);
  const [top] = [...counts].toSorted((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'));
  const name = `${top?.[0] ?? 'Roteiro'} · ${formatDayMonth(now)}`;
  return name.slice(0, ROUTE_NAME_MAX);
}

/** Ordem sugerida (vizinho mais próximo + 2-opt), começando pela parada escolhida. */
export function suggestedOrder(
  rows: readonly Pick<TriageRow, 'occurrenceId' | 'location'>[],
  startId?: string,
): string[] {
  return suggestRouteOrder(
    rows.map((row) => ({ id: row.occurrenceId, ...row.location })),
    startId,
  );
}

/** Troca a parada de lugar com a vizinha (`-1` sobe, `+1` desce); nas pontas não muda. */
export function moveStop(order: readonly string[], id: string, delta: -1 | 1): string[] {
  const index = order.indexOf(id);
  const target = index + delta;
  if (index < 0 || target < 0 || target >= order.length) return [...order];
  const next = [...order];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

/**
 * Por que a seleção ainda não vira roteiro, e como resolver; `null` quando pode. A barra mostra o
 * texto junto do botão desativado.
 */
export function routeBlockReason(rows: readonly Pick<TriageRow, 'departmentId'>[]): string | null {
  if (rows.length < ROUTE_MIN_STOPS)
    return 'Para criar um roteiro, selecione pelo menos 2 ocorrências.';
  if (rows.length > ROUTE_MAX_STOPS) {
    const extra = rows.length - ROUTE_MAX_STOPS;
    return `Um roteiro leva até ${ROUTE_MAX_STOPS} ocorrências: tire ${extra} da seleção.`;
  }
  if (new Set(rows.map((row) => row.departmentId)).size > 1) {
    return 'Um roteiro junta ocorrências de uma secretaria só: deixe na seleção as de uma delas.';
  }
  return null;
}
