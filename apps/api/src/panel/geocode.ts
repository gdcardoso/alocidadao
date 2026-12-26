import { schema, withContext, type Database } from '@alocidadao/db';
import { eq, sql } from 'drizzle-orm';
import { panelDbContext, type PanelIdentity } from './member.js';

/**
 * Endereço → ponto, para a base das equipes (A214). A consulta sai do servidor (o navegador do
 * gestor não fala com terceiros) e vai só com o endereço digitado e o município; nada de quem
 * pediu. O ponto volta para o mapa do diálogo, onde o gestor confere e ajusta.
 */
export interface GeocodeResult {
  lat: number;
  lng: number;
  /** Como o serviço descreve o lugar achado, para o gestor conferir. */
  label: string;
}

/** [oeste, sul, leste, norte], como `tenants.bounds` no contexto do painel. */
export type Bounds = [number, number, number, number];

export interface Geocoder {
  geocode(query: string, bounds: Bounds | null): Promise<GeocodeResult | null>;
}

export interface NominatimOptions {
  /** Padrão: o servidor público do OpenStreetMap (uso leve, 1 pedido por segundo). */
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
}

/** Identificação genérica do cliente, exigida pela política do Nominatim. */
const USER_AGENT = 'AloCidadao-Painel/1.0';

export function createNominatimGeocoder(options: NominatimOptions = {}): Geocoder {
  const baseUrl = (options.baseUrl ?? 'https://nominatim.openstreetmap.org').replace(/\/+$/, '');
  const fetchFn = options.fetch ?? fetch;
  const timeoutMs = options.timeoutMs ?? 5000;
  return {
    async geocode(query, bounds) {
      const params = new URLSearchParams({
        q: query,
        format: 'jsonv2',
        limit: '1',
        countrycodes: 'br',
        'accept-language': 'pt-BR',
      });
      if (bounds) {
        const [west, south, east, north] = bounds;
        // Só dentro do município: o mesmo nome de rua existe em outras cidades.
        params.set('viewbox', `${west},${north},${east},${south}`);
        params.set('bounded', '1');
      }
      const response = await fetchFn(`${baseUrl}/search?${params}`, {
        headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
        signal: AbortSignal.timeout(timeoutMs),
      });
      if (!response.ok) throw new Error(`geocoder respondeu ${response.status}`);
      const body = (await response.json()) as unknown;
      const first = Array.isArray(body)
        ? (body[0] as Record<string, unknown> | undefined)
        : undefined;
      if (!first) return null;
      const lat = Number(first.lat);
      const lng = Number(first.lon);
      if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
      return {
        lat,
        lng,
        label: typeof first.display_name === 'string' ? first.display_name : query,
      };
    },
  };
}

/** O município e a caixa dele, para a consulta (o endereço digitado raramente traz a cidade). */
export async function loadGeocodeArea(
  db: Database,
  identity: PanelIdentity,
): Promise<{ city: string; state: string; bounds: Bounds | null } | null> {
  const { tenants } = schema;
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [row] = await tx
      .select({
        city: tenants.city,
        state: tenants.state,
        west: sql<number | null>`ST_XMin(ST_Extent(${tenants.boundary}))`,
        south: sql<number | null>`ST_YMin(ST_Extent(${tenants.boundary}))`,
        east: sql<number | null>`ST_XMax(ST_Extent(${tenants.boundary}))`,
        north: sql<number | null>`ST_YMax(ST_Extent(${tenants.boundary}))`,
      })
      .from(tenants)
      .where(eq(tenants.id, identity.tenantId))
      .groupBy(tenants.id);
    if (!row) return null;
    const { west, south, east, north } = row;
    return {
      city: row.city,
      state: row.state,
      bounds:
        west === null || south === null || east === null || north === null
          ? null
          : [Number(west), Number(south), Number(east), Number(north)],
    };
  });
}
