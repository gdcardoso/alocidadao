import { describe, expect, it } from 'vitest';
import {
  createRouteBodySchema,
  deriveStopState,
  nearbyQuerySchema,
  reorderRouteBodySchema,
  ROUTE_MAX_STOPS,
  ROUTE_STOP_STATE_LABELS,
  routeProgress,
  routeProgressText,
  type RouteStopState,
} from './route.js';
import { WORK_ORDER_STATUSES, type WorkOrderStatus } from './work-order-status.js';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

describe('createRouteBodySchema', () => {
  const base = {
    name: '  Buracos do Centro ',
    teamId: id(900),
    dueDate: '2027-01-10',
    instructions: '',
    stops: [id(1), id(2)],
  };

  it('aceita de 2 a 25 paradas e normaliza nome e instruções', () => {
    expect(createRouteBodySchema.parse(base)).toMatchObject({
      name: 'Buracos do Centro',
      instructions: null,
    });
    const max = Array.from({ length: ROUTE_MAX_STOPS }, (_, i) => id(i + 1));
    expect(createRouteBodySchema.safeParse({ ...base, stops: max }).success).toBe(true);
  });

  it('recusa menos de 2, mais de 25, parada repetida e nome vazio', () => {
    expect(createRouteBodySchema.safeParse({ ...base, stops: [id(1)] }).success).toBe(false);
    const tooMany = Array.from({ length: ROUTE_MAX_STOPS + 1 }, (_, i) => id(i + 1));
    expect(createRouteBodySchema.safeParse({ ...base, stops: tooMany }).success).toBe(false);
    expect(createRouteBodySchema.safeParse({ ...base, stops: [id(1), id(1)] }).success).toBe(false);
    expect(createRouteBodySchema.safeParse({ ...base, name: '   ' }).success).toBe(false);
    expect(createRouteBodySchema.safeParse({ ...base, name: 'x'.repeat(81) }).success).toBe(false);
  });
});

describe('nearbyQuerySchema', () => {
  it('aceita só os raios oferecidos, vindos da query string', () => {
    expect(nearbyQuerySchema.parse({ occurrenceId: id(1), radius: '500' }).radius).toBe(500);
    expect(nearbyQuerySchema.safeParse({ occurrenceId: id(1), radius: '300' }).success).toBe(false);
  });
});

describe('reorderRouteBodySchema', () => {
  it('recusa lista vazia e repetida', () => {
    expect(reorderRouteBodySchema.safeParse({ workOrderIds: [] }).success).toBe(false);
    expect(reorderRouteBodySchema.safeParse({ workOrderIds: [id(1), id(1)] }).success).toBe(false);
    expect(reorderRouteBodySchema.safeParse({ workOrderIds: [id(2), id(1)] }).success).toBe(true);
  });
});

describe('deriveStopState', () => {
  const expected: Record<WorkOrderStatus, RouteStopState> = {
    assigned: 'pending',
    in_execution: 'pending',
    rework_requested: 'pending',
    awaiting_review: 'done',
    completed: 'done',
    impeded: 'impeded',
    cancelled: 'left',
  };

  it.each(WORK_ORDER_STATUSES)('%s', (status) => {
    expect(deriveStopState(status, null)).toBe(expected[status]);
  });

  it('parada tirada pelo gestor é "removed", qualquer que seja o status', () => {
    expect(deriveStopState('assigned', new Date())).toBe('removed');
    expect(deriveStopState('completed', '2027-01-01T00:00:00Z')).toBe('removed');
  });

  it('todo estado tem rótulo', () => {
    expect(Object.keys(ROUTE_STOP_STATE_LABELS)).toHaveLength(5);
  });
});

describe('routeProgress', () => {
  it('conta as paradas e encerra sem pendentes', () => {
    const open = routeProgress([
      'done',
      'done',
      'done',
      'pending',
      'pending',
      'pending',
      'impeded',
      'left',
      'removed',
    ]);
    expect(open).toEqual({ total: 7, done: 3, pending: 3, impeded: 1, left: 2, closed: false });
    expect(routeProgressText(open)).toBe('3 de 7 concluídas · 1 com impedimento');

    const closed = routeProgress(['done', 'impeded']);
    expect(closed.closed).toBe(true);
    expect(routeProgressText(routeProgress(['done', 'pending']))).toBe('1 de 2 concluída');
  });

  it('roteiro que perdeu todas as paradas também se encerra', () => {
    expect(routeProgress(['left', 'removed'])).toMatchObject({ total: 0, closed: true });
  });
});
