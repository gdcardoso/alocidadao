import { describe, expect, it } from 'vitest';
import { GOOGLE_MAPS_LEG_SIZE, googleMapsLegs, wazeUrl } from './navigation.js';

const stops = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ lat: -16.6 - i / 1000, lng: -49.2 }));
/** Parâmetros do link já decodificados (o shared não tem a lib DOM: sem URL). */
function params(url: string): { get: (key: string) => string | null } {
  const query = url.slice(url.indexOf('?') + 1);
  const entries = new Map(
    query.split('&').map((pair) => {
      const [key, value = ''] = pair.split('=');
      return [key!, decodeURIComponent(value)] as const;
    }),
  );
  return { get: (key) => entries.get(key) ?? null };
}
const at = (list: readonly { lat: number; lng: number }[], i: number) =>
  `${list[i]!.lat},${list[i]!.lng}`;

describe('googleMapsLegs', () => {
  it('sem paradas não há link', () => {
    expect(googleMapsLegs([])).toEqual([]);
  });

  it('uma parada: só o destino, saindo da posição atual', () => {
    const [url] = googleMapsLegs(stops(1));
    expect(url).toMatch(/^https:\/\/www\.google\.com\/maps\/dir\/\?api=1&/);
    const search = params(url!);
    expect(search.get('origin')).toBeNull();
    expect(search.get('destination')).toBe('-16.6,-49.2');
    expect(search.get('waypoints')).toBeNull();
    expect(search.get('travelmode')).toBe('driving');
  });

  it('dez paradas cabem num link: nove intermediárias com %7C e o destino', () => {
    const list = stops(10);
    const legs = googleMapsLegs(list);
    expect(legs).toHaveLength(1);
    expect(legs[0]).toContain('%7C');
    const search = params(legs[0]!);
    expect(search.get('waypoints')!.split('|')).toHaveLength(9);
    expect(search.get('destination')).toBe(at(list, 9));
  });

  it('onze paradas: dois trechos, o segundo começa na última parada do primeiro', () => {
    const list = stops(11);
    const legs = googleMapsLegs(list);
    expect(legs).toHaveLength(2);
    const second = params(legs[1]!);
    expect(second.get('origin')).toBe(at(list, 9));
    expect(second.get('destination')).toBe(at(list, 10));
    expect(second.get('waypoints')).toBeNull();
  });

  it('25 paradas: três trechos de 10, 10 e 5', () => {
    const legs = googleMapsLegs(stops(25));
    expect(legs).toHaveLength(3);
    expect(params(legs[2]!).get('waypoints')!.split('|')).toHaveLength(4);
    expect(GOOGLE_MAPS_LEG_SIZE).toBe(10);
  });
});

describe('wazeUrl', () => {
  it('navega até a parada', () => {
    expect(wazeUrl({ lat: -16.68, lng: -49.25 })).toBe(
      'https://waze.com/ul?ll=-16.68,-49.25&navigate=yes',
    );
  });
});
