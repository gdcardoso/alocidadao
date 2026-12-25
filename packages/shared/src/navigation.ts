import type { GeoPoint } from './geo.js';

/** Paradas por trecho no link do Google Maps: destino + até 9 intermediárias (limite do app). */
export const GOOGLE_MAPS_LEG_SIZE = 10;

const coordinate = (point: GeoPoint) => `${point.lat},${point.lng}`;

function googleMapsUrl(origin: GeoPoint | null, stops: readonly GeoPoint[]): string {
  const params: Array<[string, string]> = [['api', '1']];
  // Sem origem, o Google Maps parte da posição atual do aparelho.
  if (origin) params.push(['origin', coordinate(origin)]);
  params.push(['destination', coordinate(stops.at(-1)!)]);
  const waypoints = stops.slice(0, -1);
  if (waypoints.length > 0) params.push(['waypoints', waypoints.map(coordinate).join('|')]);
  params.push(['travelmode', 'driving']);
  // encodeURIComponent codifica "|" como %7C, como pede a documentação dos Maps URLs (o shared não
  // tem URLSearchParams: roda também no app, sem a lib DOM).
  const query = params.map(([key, value]) => `${key}=${encodeURIComponent(value)}`).join('&');
  return `https://www.google.com/maps/dir/?${query}`;
}

/**
 * Links do trajeto no Google Maps, em trechos de até `size` paradas. O primeiro parte da posição
 * atual; cada um dos seguintes começa na última parada do anterior.
 */
export function googleMapsLegs(stops: readonly GeoPoint[], size = GOOGLE_MAPS_LEG_SIZE): string[] {
  const legs: string[] = [];
  for (let start = 0; start < stops.length; start += size) {
    const origin = start === 0 ? null : stops[start - 1]!;
    legs.push(googleMapsUrl(origin, stops.slice(start, start + size)));
  }
  return legs;
}

/** Waze com destino na parada (o Waze não aceita várias paradas num link). */
export function wazeUrl(stop: GeoPoint): string {
  return `https://waze.com/ul?ll=${stop.lat},${stop.lng}&navigate=yes`;
}
