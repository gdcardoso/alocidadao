import { describe, expect, it } from 'vitest';
import { moveStop, routeBlockReason, suggestedOrder, suggestRouteName } from './route-draft';

const row = (occurrenceId: string, lng: number, departmentId = 'd1') => ({
  occurrenceId,
  location: { lat: -16.68, lng },
  departmentId,
  categoryName: 'Buraco na via',
});

describe('route-draft', () => {
  it('nome com a categoria predominante e a data', () => {
    const rows = [row('a', 1), { ...row('b', 2), categoryName: 'Calçada' }, row('c', 3)];
    expect(suggestRouteName(rows, new Date('2026-12-24T15:00:00Z'))).toBe('Buraco na via · 24 dez');
  });

  it('ordem sugerida parte do oeste ou da parada escolhida', () => {
    const rows = [row('meio', -49.25), row('leste', -49.2), row('oeste', -49.3)];
    expect(suggestedOrder(rows)).toEqual(['oeste', 'meio', 'leste']);
    expect(suggestedOrder(rows, 'leste')).toEqual(['leste', 'meio', 'oeste']);
  });

  it('sobe e desce, sem sair das pontas', () => {
    expect(moveStop(['a', 'b', 'c'], 'b', -1)).toEqual(['b', 'a', 'c']);
    expect(moveStop(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
  });

  it('diz por que a seleção não vira roteiro', () => {
    expect(routeBlockReason([row('a', 1)])).toMatch(/pelo menos 2/);
    expect(routeBlockReason(Array.from({ length: 27 }, (_, i) => row(String(i), i)))).toMatch(
      /tire 2 da seleção/,
    );
    expect(routeBlockReason([row('a', 1), row('b', 2, 'd2')])).toMatch(/secretaria só/);
    expect(routeBlockReason([row('a', 1), row('b', 2)])).toBeNull();
  });
});
