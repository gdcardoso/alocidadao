import { describe, expect, it } from 'vitest';
import {
  idsInBounds,
  routeLineGeoJson,
  routeStops,
  selectionGeoJson,
  metersPerPixel,
  spreadLocations,
} from './selection-map';

const points = [
  { id: 'a', location: { lat: -16.6, lng: -49.2 } },
  { id: 'b', location: { lat: -16.7, lng: -49.3 } },
  { id: 'c', location: { lat: -16.9, lng: -49.5 } },
];

describe('selection-map', () => {
  it('marca os selecionados e numera pela ordem', () => {
    const geo = selectionGeoJson(points, new Set(['a', 'c']), ['c', 'a']);
    expect(
      geo.features.map((f) => [f.properties.id, f.properties.selected, f.properties.label]),
    ).toEqual([
      ['a', 1, '2'],
      ['b', 0, ''],
      ['c', 1, '1'],
    ]);
    expect(geo.features[0]!.geometry.coordinates).toEqual([-49.2, -16.6]);
  });

  it('o ponto com tom warning sai marcado (pino âmbar), os outros não', () => {
    const toned = [points[0]!, { ...points[1]!, tone: 'warning' as const }];
    const geo = selectionGeoJson(toned, new Set(['a']), ['a', 'b']);
    expect(geo.features.map((f) => f.properties.warning)).toEqual([0, 1]);
  });

  it('a linha segue a ordem e fica vazia com menos de dois pontos', () => {
    expect(routeLineGeoJson(points, ['b', 'a']).geometry.coordinates).toEqual([
      [-49.3, -16.7],
      [-49.2, -16.6],
    ]);
    expect(routeLineGeoJson(points, ['a']).geometry.coordinates).toEqual([]);
  });

  it('pinos que se cobririam abrem em leque; a parada anterior fica por cima', () => {
    const close = [
      { id: 'x', location: { lat: -16.69, lng: -49.26 } },
      // ~10 m ao norte: na tela, o mesmo pino.
      { id: 'y', location: { lat: -16.68991, lng: -49.26 } },
      { id: 'far', location: { lat: -16.7, lng: -49.3 } },
    ];
    const spread = spreadLocations(close);
    expect(spread.get('far')).toEqual([-49.3, -16.7]);
    const [x, y] = [spread.get('x')!, spread.get('y')!];
    // No zoom 16 (1,6 m/px), ficam a ~28 px um do outro (o dobro do raio do leque).
    const meters = Math.hypot((x[1] - y[1]) * 111_320, (x[0] - y[0]) * 111_320 * 0.958);
    expect(meters / 1.6).toBeGreaterThan(26);
    // Mais longe (zoom 13, ~12 m/px), o leque abre na mesma medida de tela.
    const far = spreadLocations(close, metersPerPixel(13, -16.69));
    expect(far.get('far')).toEqual([-49.3, -16.7]);
    expect(Math.abs(far.get('x')![1] - far.get('y')![1])).toBeGreaterThan(Math.abs(x[1] - y[1]));
    const geo = selectionGeoJson(close, new Set(), ['x', 'y']);
    expect(geo.features.map((f) => f.properties.rank)).toEqual([-1, -2, -10_000]);
    expect(routeLineGeoJson(close, ['x', 'y']).geometry.coordinates).toEqual([x, y]);
  });

  it('paradas reais na ordem e linha pelas ruas quando há trechos', () => {
    expect(routeStops(points, ['c', 'zzz', 'a'])).toEqual([
      [-49.5, -16.9],
      [-49.2, -16.6],
    ]);
    const legs: [number, number][][] = [
      [
        [-49.31, -16.71],
        [-49.21, -16.61],
      ],
    ];
    expect(routeLineGeoJson(points, ['b', 'a'], undefined, legs).geometry.coordinates).toEqual([
      [-49.3, -16.7],
      [-49.31, -16.71],
      [-49.21, -16.61],
      [-49.2, -16.6],
    ]);
  });

  it('acha os pontos dentro do retângulo', () => {
    expect(idsInBounds(points, [-49.35, -16.75, -49.15, -16.55])).toEqual(['a', 'b']);
  });
});
