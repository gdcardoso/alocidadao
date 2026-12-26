import { describe, expect, it, vi } from 'vitest';
import { createNominatimGeocoder } from './geocode.js';

const ok = (body: unknown) =>
  vi.fn(async () => new Response(JSON.stringify(body), { status: 200 })) as unknown as typeof fetch;

describe('nominatim geocoder', () => {
  it('asks only inside the city box and returns the first point', async () => {
    const fetchFn = ok([
      { lat: '-16.68', lon: '-49.25', display_name: 'Rua 82, Setor Sul, Goiânia' },
    ]);
    const geocoder = createNominatimGeocoder({ baseUrl: 'https://geo.test/', fetch: fetchFn });
    const result = await geocoder.geocode('Rua 82, 50, Goiânia - GO', [-49.4, -16.8, -49.1, -16.5]);
    expect(result).toEqual({ lat: -16.68, lng: -49.25, label: 'Rua 82, Setor Sul, Goiânia' });
    const [url, init] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    const parsed = new URL(url as string);
    expect(parsed.origin + parsed.pathname).toBe('https://geo.test/search');
    expect(parsed.searchParams.get('viewbox')).toBe('-49.4,-16.5,-49.1,-16.8');
    expect(parsed.searchParams.get('bounded')).toBe('1');
    expect(parsed.searchParams.get('countrycodes')).toBe('br');
    expect((init as RequestInit).headers).toMatchObject({ 'User-Agent': 'AloCidadao-Painel/1.0' });
  });

  it('nothing found is null; without bounds there is no box', async () => {
    const fetchFn = ok([]);
    const geocoder = createNominatimGeocoder({ fetch: fetchFn });
    expect(await geocoder.geocode('Rua Inexistente', null)).toBeNull();
    const [url] = (fetchFn as unknown as ReturnType<typeof vi.fn>).mock.calls[0]!;
    expect(new URL(url as string).searchParams.has('viewbox')).toBe(false);
  });

  it('a failing service throws', async () => {
    const fetchFn = vi.fn(async () => new Response('', { status: 503 })) as unknown as typeof fetch;
    await expect(createNominatimGeocoder({ fetch: fetchFn }).geocode('x', null)).rejects.toThrow();
  });
});
