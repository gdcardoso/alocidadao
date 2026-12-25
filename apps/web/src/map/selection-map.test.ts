import { describe, expect, it } from 'vitest';
import { idsInBounds, routeLineGeoJson, selectionGeoJson } from './selection-map';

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

  it('a linha segue a ordem e fica vazia com menos de dois pontos', () => {
    expect(routeLineGeoJson(points, ['b', 'a']).geometry.coordinates).toEqual([
      [-49.3, -16.7],
      [-49.2, -16.6],
    ]);
    expect(routeLineGeoJson(points, ['a']).geometry.coordinates).toEqual([]);
  });

  it('acha os pontos dentro do retângulo', () => {
    expect(idsInBounds(points, [-49.35, -16.75, -49.15, -16.55])).toEqual(['a', 'b']);
  });
});
