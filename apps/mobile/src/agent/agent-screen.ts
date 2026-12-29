import type { GeoPoint } from '@alocidadao/shared';
import type { AgentCardView } from './agent-view';

// Peças puras da tela A1: área inicial do mapa e o texto lido pelo leitor de tela no cartão.

/** `[oeste, sul, leste, norte]`, como o `bounds` da câmera do MapLibre. */
export type Bounds = [west: number, south: number, east: number, north: number];

/**
 * Menor lado da área, em graus (~550 m): com um ponto só (ou todos juntos) o mapa não chega ao
 * zoom máximo.
 */
export const MIN_SPAN_DEG = 0.005;

/** Área que mostra todos os pontos (pinos e o agente); `null` sem pontos. */
export function mapBounds(points: readonly GeoPoint[], minSpan = MIN_SPAN_DEG): Bounds | null {
  if (points.length === 0) return null;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const { lat, lng } of points) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  const widen = (low: number, high: number): [number, number] => {
    const missing = minSpan - (high - low);
    return missing > 0 ? [low - missing / 2, high + missing / 2] : [low, high];
  };
  [west, east] = widen(west, east);
  [south, north] = widen(south, north);
  return [west, south, east, north];
}

/** Texto do cartão para o leitor de tela, na ordem em que aparece. */
export function workOrderCardLabel(view: AgentCardView): string {
  return [
    view.categoryName,
    view.problemName,
    view.isNew ? 'Nova' : null,
    view.contested ? 'retorno de contestação' : null,
    view.address,
    view.teamName ? `equipe ${view.teamName}` : null,
    view.distance ? `a ${view.distance}` : null,
    view.badge.label,
    view.reportsLabel,
    view.timeLabel,
    view.offlineNote,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Distância, em pixels, entre o ponto e cada pino espalhado. */
const SPREAD_RADIUS_PX = 26;

/**
 * Deslocamento em pixels de cada pino do mapa (M14): atividades no mesmo ponto (a ~10 m, ex.:
 * retorno e atividade nova da mesma ocorrência) ficavam uma sob a outra, e só a de cima era
 * tocável. As do mesmo ponto se abrem num círculo em volta dele; as sozinhas ficam no lugar.
 */
export function markerOffsets(
  items: readonly { id: string; location: GeoPoint }[],
): Map<string, [number, number]> {
  const groups = new Map<string, string[]>();
  for (const item of items) {
    // 4 casas decimais: ~11 m na latitude.
    const key = `${item.location.lat.toFixed(4)},${item.location.lng.toFixed(4)}`;
    groups.set(key, [...(groups.get(key) ?? []), item.id]);
  }
  const offsets = new Map<string, [number, number]>();
  for (const ids of groups.values()) {
    ids.forEach((id, index) => {
      if (ids.length === 1) {
        offsets.set(id, [0, 0]);
        return;
      }
      const angle = (2 * Math.PI * index) / ids.length - Math.PI / 2;
      offsets.set(id, [
        Math.round(Math.cos(angle) * SPREAD_RADIUS_PX),
        Math.round(Math.sin(angle) * SPREAD_RADIUS_PX),
      ]);
    });
  }
  return offsets;
}
