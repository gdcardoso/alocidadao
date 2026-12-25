import type { GeoPoint } from '@alocidadao/shared';
import type { ExpressionSpecification, LayerSpecification } from 'maplibre-gl';
import { PIN_COLORS } from './map-style';

/** Ponto do mapa de seleção: só o que ele desenha. */
export interface SelectionPoint {
  id: string;
  location: GeoPoint;
}

export const SELECTION_SOURCE_ID = 'selection-points';
export const SELECTION_PIN_LAYER_ID = 'selection-pins';
export const ROUTE_SOURCE_ID = 'selection-route';

const UNSELECTED = '#64748B';
const STROKE = '#FFFFFF';

export interface SelectionFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: { id: string; selected: 0 | 1; label: string };
  }[];
}

/**
 * Pontos com a marca de selecionado e o rótulo: o número da parada quando há ordem (o mesmo da
 * lista), senão vazio.
 */
export function selectionGeoJson(
  points: readonly SelectionPoint[],
  selectedIds: ReadonlySet<string>,
  order: readonly string[] = [],
): SelectionFeatureCollection {
  const position = new Map(order.map((id, index) => [id, index + 1]));
  return {
    type: 'FeatureCollection',
    features: points.map((point) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [point.location.lng, point.location.lat] },
      properties: {
        id: point.id,
        selected: selectedIds.has(point.id) ? 1 : 0,
        label: position.has(point.id) ? String(position.get(point.id)) : '',
      },
    })),
  };
}

export interface RouteLineFeature {
  type: 'Feature';
  geometry: { type: 'LineString'; coordinates: [number, number][] };
  properties: Record<string, never>;
}

/** Linha do trajeto na ordem dada; com menos de 2 pontos, linha vazia. */
export function routeLineGeoJson(
  points: readonly SelectionPoint[],
  order: readonly string[],
): RouteLineFeature {
  const byId = new Map(points.map((point) => [point.id, point]));
  const coordinates = order
    .map((id) => byId.get(id))
    .filter((point): point is SelectionPoint => point !== undefined)
    .map((point) => [point.location.lng, point.location.lat] as [number, number]);
  return {
    type: 'Feature',
    geometry: { type: 'LineString', coordinates: coordinates.length >= 2 ? coordinates : [] },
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

/** Camadas: trajeto (embaixo), pinos (cinza; azul se selecionado) e o número da parada. */
export function selectionLayers(): LayerSpecification[] {
  return [
    {
      id: 'selection-route-line',
      type: 'line',
      source: ROUTE_SOURCE_ID,
      layout: { 'line-join': 'round', 'line-cap': 'round' },
      paint: { 'line-color': PIN_COLORS.primary, 'line-width': 3, 'line-opacity': 0.7 },
    },
    {
      id: SELECTION_PIN_LAYER_ID,
      type: 'circle',
      source: SELECTION_SOURCE_ID,
      paint: {
        'circle-radius': ['case', SELECTED_FILTER, 12, 8],
        'circle-color': ['case', SELECTED_FILTER, PIN_COLORS.primary, UNSELECTED],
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
      },
      paint: { 'text-color': STROKE },
    },
  ];
}
