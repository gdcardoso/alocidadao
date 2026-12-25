import { describe, expect, it } from 'vitest';
import { notificationPushMessage } from './message.js';

describe('notificationPushMessage', () => {
  it('notification message carries only kind, tenant and id', () => {
    expect(
      notificationPushMessage('request_in_progress', '2026-000123', {
        tenantId: 't-1',
        requestId: 'r-1',
      }),
    ).toEqual({
      title: 'Alô Cidadão',
      body: 'Solicitação 2026-000123: em atendimento',
      data: { kind: 'request_in_progress', tenantId: 't-1', requestId: 'r-1' },
    });
    expect(
      notificationPushMessage('work_order_assigned', '2026-000123', {
        tenantId: 't-1',
        workOrderId: 'w-1',
      }),
    ).toEqual({
      title: 'Alô Cidadão',
      body: 'Nova atividade: 2026-000123',
      data: { kind: 'work_order_assigned', tenantId: 't-1', workOrderId: 'w-1' },
    });
  });

  it('route push carries the route id and names the route (#13)', () => {
    expect(
      notificationPushMessage(
        'route_assigned',
        '2026-000123',
        { tenantId: 't-1', routeId: 'r-9' },
        { routeName: 'Setor Sul', stopCount: 3 },
      ),
    ).toEqual({
      title: 'Alô Cidadão',
      body: 'Novo roteiro: Setor Sul (3 paradas)',
      data: { kind: 'route_assigned', tenantId: 't-1', routeId: 'r-9' },
    });
  });
});
