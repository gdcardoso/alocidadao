import { distanceMeters, type GeoPoint } from './geo.js';

/** Parada para ordenar: o id e onde fica. */
export interface RoutePoint extends GeoPoint {
  id: string;
}

/** Comprimento do caminho aberto (sem voltar ao início), em metros. */
export function routeLengthMeters(points: readonly GeoPoint[]): number {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += distanceMeters(points[i - 1]!, points[i]!);
  return total;
}

/** Ponto mais a oeste (menor longitude); empate pela latitude e depois pelo id, para ser estável. */
function westmost(points: readonly RoutePoint[]): RoutePoint {
  let best = points[0]!;
  for (const point of points) {
    if (
      point.lng < best.lng ||
      (point.lng === best.lng &&
        (point.lat < best.lat || (point.lat === best.lat && point.id < best.id)))
    ) {
      best = point;
    }
  }
  return best;
}

/** Vizinho mais próximo a partir de `start`; empate pelo id. */
function nearestNeighbor(points: readonly RoutePoint[], start: RoutePoint): RoutePoint[] {
  const left = points.filter((point) => point.id !== start.id);
  const path = [start];
  let current = start;
  while (left.length > 0) {
    let bestIndex = 0;
    let bestDistance = Number.POSITIVE_INFINITY;
    left.forEach((point, index) => {
      const meters = distanceMeters(current, point);
      if (meters < bestDistance || (meters === bestDistance && point.id < left[bestIndex]!.id)) {
        bestDistance = meters;
        bestIndex = index;
      }
    });
    current = left.splice(bestIndex, 1)[0]!;
    path.push(current);
  }
  return path;
}

/**
 * 2-opt no caminho aberto: inverte trechos enquanto isso encurta o percurso. O primeiro ponto fica
 * fixo (é o início escolhido); o último pode mudar.
 */
function twoOpt(path: RoutePoint[]): RoutePoint[] {
  const dist = distanceMeters;
  let improved = true;
  while (improved) {
    improved = false;
    for (let i = 1; i < path.length - 1; i++) {
      for (let k = i + 1; k < path.length; k++) {
        const before = path[i - 1]!;
        const first = path[i]!;
        const last = path[k]!;
        const after = path[k + 1];
        const current = dist(before, first) + (after ? dist(last, after) : 0);
        const swapped = dist(before, last) + (after ? dist(first, after) : 0);
        if (swapped < current - 1e-6) {
          // oxlint-disable-next-line unicorn/no-array-reverse -- slice já é uma cópia (Hermes sem toReversed)
          path.splice(i, k - i + 1, ...path.slice(i, k + 1).reverse());
          improved = true;
        }
      }
    }
  }
  return path;
}

/**
 * Ordem de visita sugerida (#13): começa em `startId` (padrão: a parada mais a oeste), segue para a
 * mais próxima ainda não visitada e depois desfaz cruzamentos (2-opt). Distância em linha reta.
 * Determinística: os mesmos pontos dão sempre a mesma ordem. Devolve os ids na ordem.
 */
export function suggestRouteOrder(points: readonly RoutePoint[], startId?: string): string[] {
  if (points.length === 0) return [];
  const start = points.find((point) => point.id === startId) ?? westmost(points);
  return twoOpt(nearestNeighbor(points, start)).map((point) => point.id);
}
