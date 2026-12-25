import type { RouteStop } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { pendingIds, reconcileOrder, stopStateText, withPendingOrder } from './route-view';

const stop = (workOrderId: string, state: RouteStop['state']): RouteStop => ({
  position: 1,
  occurrenceId: `o-${workOrderId}`,
  workOrderId,
  protocol: workOrderId,
  categoryName: 'Buraco',
  icon: null,
  iconGroup: 'infrastructure',
  address: null,
  location: { lat: 0, lng: 0 },
  hasRisk: false,
  state,
  leftReason: null,
  canOpen: true,
});

describe('route-view', () => {
  it('as pendentes trocam de lugar entre si; a concluída fica', () => {
    const stops = [stop('a', 'pending'), stop('b', 'done'), stop('c', 'pending')];
    expect(pendingIds(stops)).toEqual(['a', 'c']);
    expect(withPendingOrder(stops, ['c', 'a']).map((s) => s.workOrderId)).toEqual(['c', 'b', 'a']);
  });

  it('o estado de quem saiu traz o motivo', () => {
    expect(stopStateText({ state: 'left', leftReason: 'Reatribuída a Equipe B' })).toBe(
      'Saiu do roteiro: Reatribuída a Equipe B',
    );
    expect(stopStateText({ state: 'left', leftReason: null })).toBe(
      'Saiu do roteiro (sem motivo registrado)',
    );
  });
});

describe('reconcileOrder', () => {
  it('drops ids no longer pending and appends new pending ones', () => {
    expect(reconcileOrder(['a', 'b', 'c'], ['c', 'b'])).toEqual(['b', 'c']);
    expect(reconcileOrder(['b'], ['a', 'b'])).toEqual(['b', 'a']);
  });
});
