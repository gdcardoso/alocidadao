/**
 * Traçado pelas ruas entre as paradas do roteiro, só para mostrar o caminho no mapa (sem
 * navegação, tempo ou instruções). Vem do servidor público de demonstração do OSRM, sobre o
 * OpenStreetMap: sem garantia de disponibilidade, então quem chama cai na linha reta quando
 * a resposta não vem.
 */

export type LngLat = [number, number];

export const OSRM_ROUTE_URL = 'https://router.project-osrm.org/route/v1/driving';
/** Paradas por pedido: o servidor de demonstração recusa listas longas. Acima disso, em partes. */
export const MAX_WAYPOINTS_PER_REQUEST = 25;

interface OsrmResponse {
  code: string;
  routes?: { legs: { steps: { geometry: { coordinates: LngLat[] } }[] }[] }[];
}

/** Chave estável das paradas (6 casas, ~10 cm): identifica o mesmo trajeto entre desenhos. */
export function stopsKey(stops: readonly LngLat[]): string {
  return stops.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
}

/** Paradas em janelas de até `size`, cada uma começando onde a anterior terminou. */
export function chunkStops(stops: readonly LngLat[], size = MAX_WAYPOINTS_PER_REQUEST): LngLat[][] {
  if (stops.length <= size) return [[...stops]];
  const chunks: LngLat[][] = [];
  for (let start = 0; start < stops.length - 1; start += size - 1) {
    chunks.push(stops.slice(start, start + size));
  }
  return chunks;
}

/** Um trecho (perna) por par de paradas consecutivas, a partir da resposta do OSRM. */
export function legsFromOsrm(response: OsrmResponse, stopCount: number): LngLat[][] | null {
  const legs = response.code === 'Ok' ? response.routes?.[0]?.legs : undefined;
  if (!legs || legs.length !== stopCount - 1) return null;
  return legs.map((leg) => {
    const line: LngLat[] = [];
    for (const step of leg.steps) {
      for (const coordinate of step.geometry.coordinates) {
        const last = line[line.length - 1];
        if (!last || last[0] !== coordinate[0] || last[1] !== coordinate[1]) line.push(coordinate);
      }
    }
    return line;
  });
}

async function fetchChunk(stops: readonly LngLat[]): Promise<LngLat[][]> {
  const path = stops.map(([lng, lat]) => `${lng.toFixed(6)},${lat.toFixed(6)}`).join(';');
  const response = await fetch(
    `${OSRM_ROUTE_URL}/${path}?overview=false&steps=true&geometries=geojson`,
  );
  if (!response.ok) throw new Error(`OSRM ${response.status}`);
  const legs = legsFromOsrm((await response.json()) as OsrmResponse, stops.length);
  if (!legs) throw new Error('OSRM sem rota');
  return legs;
}

/** Trajetos já pedidos nesta aba: o zoom e a volta à página não pedem de novo. */
const cache = new Map<string, Promise<LngLat[][]>>();

/**
 * Trechos pelas ruas entre as paradas, na ordem (um a menos que as paradas); `null` se o
 * serviço falhar ou não achar caminho. Uma falha não fica guardada: a próxima vez tenta de novo.
 */
export async function fetchStreetLegs(
  stops: readonly LngLat[],
  signal?: AbortSignal,
): Promise<LngLat[][] | null> {
  if (stops.length < 2) return null;
  const key = stopsKey(stops);
  let pending = cache.get(key);
  if (!pending) {
    pending = Promise.all(chunkStops(stops).map(fetchChunk)).then((parts) => parts.flat());
    cache.set(key, pending);
    pending.catch(() => cache.delete(key));
  }
  try {
    const legs = await pending;
    return signal?.aborted ? null : legs;
  } catch {
    return null;
  }
}

/**
 * Linha final: sai de cada pino como ele é desenhado (com o leque dos colados), segue o trecho
 * pelas ruas e chega ao próximo pino. Sem trechos que batam com as paradas, a linha reta.
 */
export function streetLineCoordinates(
  pins: readonly LngLat[],
  legs: readonly LngLat[][] | null | undefined,
): LngLat[] {
  if (!legs || legs.length !== pins.length - 1) return [...pins];
  const line: LngLat[] = [];
  pins.forEach((pin, index) => {
    line.push(pin);
    const leg = legs[index];
    if (leg) line.push(...leg);
  });
  return line;
}
