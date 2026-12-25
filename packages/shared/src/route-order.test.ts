import { describe, expect, it } from 'vitest';
import { routeLengthMeters, suggestRouteOrder, type RoutePoint } from './route-order.js';

// ~111 m por 0,001° de latitude; perto do equador a longitude vale quase o mesmo.
const p = (id: string, lat: number, lng: number): RoutePoint => ({ id, lat, lng });

describe('suggestRouteOrder', () => {
  it('lida com vazio, um e dois pontos', () => {
    expect(suggestRouteOrder([])).toEqual([]);
    expect(suggestRouteOrder([p('a', 0, 0)])).toEqual(['a']);
    expect(suggestRouteOrder([p('b', 0, 0.002), p('a', 0, 0.001)])).toEqual(['a', 'b']);
  });

  it('pontos numa linha saem em sequência, a partir do mais a oeste', () => {
    const points = [p('c', 0, 0.003), p('a', 0, 0.001), p('d', 0, 0.004), p('b', 0, 0.002)];
    expect(suggestRouteOrder(points)).toEqual(['a', 'b', 'c', 'd']);
  });

  it('respeita a parada inicial escolhida', () => {
    const points = [p('a', 0, 0.001), p('b', 0, 0.002), p('c', 0, 0.003)];
    expect(suggestRouteOrder(points, 'c')).toEqual(['c', 'b', 'a']);
    // Início desconhecido cai no padrão.
    expect(suggestRouteOrder(points, 'zzz')).toEqual(['a', 'b', 'c']);
  });

  it('o 2-opt tira o cruzamento que o vizinho mais próximo deixa', () => {
    // O vizinho mais próximo a partir de "a" vai a "b" (perto), depois "d" e "c" cruzando o caminho.
    const points = [
      p('a', 0, 0),
      p('b', 0.0005, 0.0006),
      p('c', 0.003, 0.0001),
      p('d', 0.0001, 0.003),
      p('e', 0.0032, 0.0032),
    ];
    const order = suggestRouteOrder(points);
    expect(order[0]).toBe('a');
    const byId = new Map(points.map((point) => [point.id, point]));
    const length = routeLengthMeters(order.map((id) => byId.get(id)!));
    // Nenhuma troca de dois trechos encurta o caminho sugerido.
    for (let i = 1; i < order.length - 1; i++) {
      for (let k = i + 1; k < order.length; k++) {
        const swapped = [
          ...order.slice(0, i),
          ...order.slice(i, k + 1).toReversed(),
          ...order.slice(k + 1),
        ];
        expect(routeLengthMeters(swapped.map((id) => byId.get(id)!))).toBeGreaterThanOrEqual(
          length - 1e-6,
        );
      }
    }
  });

  it('é determinística e devolve cada id uma vez', () => {
    const points = Array.from({ length: 25 }, (_, i) =>
      p(
        `s${String(i).padStart(2, '0')}`,
        -16.68 + ((i * 7) % 11) * 0.001,
        -49.25 + ((i * 5) % 13) * 0.001,
      ),
    );
    const first = suggestRouteOrder(points);
    expect(suggestRouteOrder(points.toReversed())).toEqual(first);
    expect(first.toSorted()).toEqual(points.map((point) => point.id).toSorted());
  });

  it('25 paradas em poucos milissegundos', () => {
    const points = Array.from({ length: 25 }, (_, i) =>
      p(String(i), -16.68 + Math.sin(i) * 0.01, -49.25 + Math.cos(i * 1.7) * 0.01),
    );
    const start = Date.now();
    suggestRouteOrder(points);
    expect(Date.now() - start).toBeLessThan(50);
  });
});
