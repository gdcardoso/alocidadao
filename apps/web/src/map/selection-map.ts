import type { GeoPoint } from '@alocidadao/shared';
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import { PIN_COLORS } from './map-style';
import { type LngLat, streetLineCoordinates } from './street-route';

/** Ponto do mapa de seleção: só o que ele desenha. */
export interface SelectionPoint {
  id: string;
  location: GeoPoint;
  /** `warning`: pino âmbar (parada com impedimento), na cor do selo da lista. */
  tone?: 'warning';
  /** O que o pino é (categoria, protocolo, endereço): a dica ao passar o mouse (A253). */
  hint?: readonly string[];
}

export const SELECTION_SOURCE_ID = 'selection-points';
export const SELECTION_PIN_LAYER_ID = 'selection-pins';
export const ROUTE_SOURCE_ID = 'selection-route';

const UNSELECTED = '#64748B';
const STROKE = '#FFFFFF';
/** Traçado do roteiro: `--primary-strong`, para não se confundir com o azul das pendentes. */
const ROUTE_LINE = '#003F87';

export interface SelectionFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: { id: string; selected: 0 | 1; warning: 0 | 1; label: string; rank: number };
  }[];
}

/** Abaixo desta distância na tela (px), dois pinos se cobrem: abrem em leque. */
const CLOSE_PX = 26;
/** Raio do leque na tela (px): os pinos ficam lado a lado, sem cobrir o número. */
const SPREAD_PX = 14;
const METERS_PER_DEGREE = 111_320;
/** Sem o zoom (testes, primeiro desenho): metros por pixel do zoom 16, o máximo do enquadramento. */
export const DEFAULT_METERS_PER_PIXEL = 1.6;

/** Metros por pixel no zoom e na latitude dados (blocos de 512 px do MapLibre). */
export function metersPerPixel(zoom: number, lat: number): number {
  return (40_075_016.686 * Math.cos((lat * Math.PI) / 180)) / (512 * 2 ** zoom);
}

/**
 * Posições na tela de cada ponto: os que se cobririam no zoom atual (dois relatos na mesma
 * quadra, "Rua 4, 900" e "Rua 4, 910") abrem num pequeno círculo em volta do centro do grupo, para
 * nenhum número ficar escondido sob outro. Os demais ficam onde estão. Recalculado a cada zoom.
 */
export function spreadLocations(
  points: readonly SelectionPoint[],
  mpp: number = DEFAULT_METERS_PER_PIXEL,
): Map<string, [number, number]> {
  const closeMeters = CLOSE_PX * mpp;
  const spreadMeters = SPREAD_PX * mpp;
  const result = new Map<string, [number, number]>();
  const placed = new Set<string>();
  for (const point of points) {
    if (placed.has(point.id)) continue;
    const cosLat = Math.cos((point.location.lat * Math.PI) / 180);
    const meters = (a: GeoPoint, b: GeoPoint) =>
      Math.hypot((a.lat - b.lat) * METERS_PER_DEGREE, (a.lng - b.lng) * METERS_PER_DEGREE * cosLat);
    const group = points.filter(
      (other) => !placed.has(other.id) && meters(point.location, other.location) < closeMeters,
    );
    for (const member of group) placed.add(member.id);
    if (group.length === 1) {
      result.set(point.id, [point.location.lng, point.location.lat]);
      continue;
    }
    const lat = group.reduce((sum, m) => sum + m.location.lat, 0) / group.length;
    const lng = group.reduce((sum, m) => sum + m.location.lng, 0) / group.length;
    group.forEach((member, index) => {
      const angle = (2 * Math.PI * index) / group.length - Math.PI / 2;
      result.set(member.id, [
        lng + (Math.cos(angle) * spreadMeters) / (METERS_PER_DEGREE * cosLat),
        lat - (Math.sin(angle) * spreadMeters) / METERS_PER_DEGREE,
      ]);
    });
  }
  return result;
}

/**
 * Pontos com a marca de selecionado e o rótulo: o número da parada quando há ordem (o mesmo da
 * lista), senão vazio.
 */
export function selectionGeoJson(
  points: readonly SelectionPoint[],
  selectedIds: ReadonlySet<string>,
  order: readonly string[] = [],
  mpp: number = DEFAULT_METERS_PER_PIXEL,
): SelectionFeatureCollection {
  const position = new Map(order.map((id, index) => [id, index + 1]));
  const spread = spreadLocations(points, mpp);
  return {
    type: 'FeatureCollection',
    features: points.map((point) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: spread.get(point.id)! },
      properties: {
        id: point.id,
        selected: selectedIds.has(point.id) ? 1 : 0,
        warning: point.tone === 'warning' ? 1 : 0,
        label: position.has(point.id) ? String(position.get(point.id)) : '',
        // Quem passa por cima quando ainda se tocam: a parada anterior (o 1 sobre o 2).
        rank: position.has(point.id) ? -position.get(point.id)! : -10_000,
      },
    })),
  };
}

export interface RouteLineFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  properties: Record<string, never>;
}

/** Paradas na ordem dada, onde de fato estão (sem o leque): o que vai para o traçado de ruas. */
export function routeStops(points: readonly SelectionPoint[], order: readonly string[]): LngLat[] {
  const byId = new Map(points.map((point) => [point.id, point.location]));
  return order
    .map((id) => byId.get(id))
    .filter((location): location is GeoPoint => location !== undefined)
    .map(({ lng, lat }) => [lng, lat]);
}

/**
 * Linha do trajeto na ordem dada; com menos de 2 pontos, linha vazia. Com `legs` (um trecho pelas
 * ruas por par de paradas, de `routeStops`), segue as ruas; sem eles, liga os pinos em linha reta.
 */
export function routeLineGeoJson(
  points: readonly SelectionPoint[],
  order: readonly string[],
  mpp: number = DEFAULT_METERS_PER_PIXEL,
  legs?: readonly LngLat[][] | null,
): RouteLineFeature {
  // A linha passa pelos pinos como são desenhados (com o leque dos pontos colados).
  const spread = spreadLocations(points, mpp);
  const pins = order
    .map((id) => spread.get(id))
    .filter((coordinate): coordinate is [number, number] => coordinate !== undefined);
  return {
    type: 'Feature',
    geometry: {
      type: 'LineString',
      coordinates: pins.length >= 2 ? streetLineCoordinates(pins, legs) : [],
    },
    properties: {},
  };
}

/** Ids dos pontos dentro do retângulo `[oeste, sul, leste, norte]`. */
export function idsInBounds(
  points: readonly SelectionPoint[],
  [west, south, east, north]: [number, number, number, number],
): string[] {
  return points
    .filter(
      ({ location: { lat, lng } }) => lng >= west && lng <= east && lat >= south && lat <= north,
    )
    .map((point) => point.id);
}

const SELECTED_FILTER: ExpressionSpecification = ['==', ['get', 'selected'], 1];
const WARNING_FILTER: ExpressionSpecification = ['==', ['get', 'warning'], 1];

/**
 * Camadas: trajeto (embaixo), pinos (cinza; azul se selecionado; âmbar com impedimento) e o
 * número da parada.
 */
export function selectionLayers(): LayerSpecification[] {
  return [
    // O traçado pelas ruas: contorno branco embaixo (não some sobre as vias amarelas do mapa
    // base) e um azul mais escuro que o das paradas pendentes, dos ônibus e dos lagos.
    {
      id: 'selection-route-casing',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': STROKE, 'line-width': 7, 'line-opacity': 0.9 },
    },
    {
      id: 'selection-route-line',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': ROUTE_LINE, 'line-width': 4 },
    },
    {
      id: SELECTION_PIN_LAYER_ID,
      type: 'circle',
      source: SELECTION_SOURCE_ID,
      layout: { 'circle-sort-key': ['get', 'rank'] },
      paint: {
        'circle-radius': ['case', SELECTED_FILTER, 12, 8],
        'circle-color': [
          'case',
          WARNING_FILTER,
          PIN_COLORS.warning,
          SELECTED_FILTER,
          PIN_COLORS.primary,
          UNSELECTED,
        ],
        'circle-stroke-color': STROKE,
        'circle-stroke-width': ['case', SELECTED_FILTER, 3, 2],
      },
    },
    {
      id: 'selection-pin-labels',
      type: 'symbol',
      source: SELECTION_SOURCE_ID,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Bold'],
        'text-size': 13,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'symbol-sort-key': ['get', 'rank'],
      },
      paint: { 'text-color': STROKE },
    },
  ];
}
