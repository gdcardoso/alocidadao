import { ROUTE_STOP_STATE_LABELS, type RouteStop, type RouteStopState } from '@alocidadao/shared';

/** Tom do selo de cada estado da parada (a que saiu: `muted`, com fundo próprio sobre o cinza). */
export const STOP_TONE: Record<RouteStopState, 'primary' | 'success' | 'warning' | 'muted'> = {
  pending: 'primary',
  done: 'success',
  impeded: 'warning',
  left: 'muted',
  removed: 'muted',
};

/** Texto do estado, com o motivo quando a parada saiu. */
export function stopStateText(stop: Pick<RouteStop, 'state' | 'leftReason'>): string {
  const label = ROUTE_STOP_STATE_LABELS[stop.state];
  if (stop.state !== 'left') return label;
  return stop.leftReason ? `${label}: ${stop.leftReason}` : `${label} (sem motivo registrado)`;
}

/** Ids das paradas pendentes, na ordem do roteiro. */
export function pendingIds(stops: readonly RouteStop[]): string[] {
  return stops.filter((stop) => stop.state === 'pending').map((stop) => stop.workOrderId);
}

/**
 * As paradas como ficam com a nova ordem das pendentes: elas trocam entre si os lugares que já
 * ocupavam; as outras ficam onde estão (a mesma regra da API).
 */
export function withPendingOrder(
  stops: readonly RouteStop[],
  order: readonly string[],
): RouteStop[] {
  const byId = new Map(stops.map((stop) => [stop.workOrderId, stop]));
  const queue = order.map((id) => byId.get(id)).filter((stop): stop is RouteStop => Boolean(stop));
  let next = 0;
  return stops.map((stop) => (stop.state === 'pending' ? (queue[next++] ?? stop) : stop));
}

/**
 * Rascunho da ordem alinhado às pendentes atuais (a busca pode ter sido refeita): tira as que não
 * estão mais pendentes e põe no fim as que passaram a estar.
 */
export function reconcileOrder(draft: readonly string[], pending: readonly string[]): string[] {
  const current = new Set(pending);
  const kept = draft.filter((id) => current.has(id));
  const known = new Set(kept);
  return [...kept, ...pending.filter((id) => !known.has(id))];
}
