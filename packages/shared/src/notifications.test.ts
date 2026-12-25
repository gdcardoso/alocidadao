import { describe, expect, it } from 'vitest';
import {
  AGENT_PUSH_KINDS,
  CITIZEN_PUSH_KINDS,
  NOTIFICATION_KINDS,
  PANEL_NOTIFICATION_KINDS,
  PUSH_TITLE,
  completionEmail,
  notificationText,
  panelNotificationSchema,
  panelNotificationsResponseSchema,
  type NotificationKind,
} from './notifications.js';

describe('notificationText', () => {
  const cases: Array<[NotificationKind, string]> = [
    ['request_in_progress', 'Solicitação 2026-000123: em atendimento'],
    ['request_rejected', 'Solicitação 2026-000123: recusada. Veja o motivo no app'],
    ['request_awaiting_confirmation', 'Solicitação 2026-000123: concluída. Confira as fotos'],
    ['request_reopened', 'Solicitação 2026-000123: voltou para análise'],
    ['work_order_assigned', 'Nova atividade: 2026-000123'],
    ['work_order_rework', 'Ajuste pedido: 2026-000123'],
    ['work_order_impeded', 'Ocorrência 2026-000123: impedimento registrado'],
    ['request_contested', 'Relato 2026-000123: contestado pelo cidadão'],
    ['occurrence_new', 'Ocorrência 2026-000123: chegou na triagem'],
    ['request_cancelled', 'Relato 2026-000123: cancelado pelo cidadão'],
    ['workflow_step_entered', 'Ocorrência 2026-000123: encaminhada para a sua secretaria'],
    [
      'request_pending_utility',
      'Solicitação 2026-000123: aguardando a concessionária de água e esgoto',
    ],
    ['request_resumed', 'Solicitação 2026-000123: atendimento retomado'],
    ['utility_pending_reminder', 'Ocorrência 2026-000123: segue pendente da concessionária'],
    [
      'field_report_received',
      'Ocorrência 2026-000123: registro de campo chegou depois de a atividade mudar',
    ],
  ];

  it.each(cases)('returns the text of %s', (kind, text) => {
    expect(notificationText(kind, '2026-000123')).toBe(text);
  });

  it('names the route and its stops for route_assigned (#13)', () => {
    expect(
      notificationText('route_assigned', '2026-000123', {
        routeName: 'Buracos do Centro',
        stopCount: 7,
      }),
    ).toBe('Novo roteiro: Buracos do Centro (7 paradas)');
    expect(
      notificationText('route_assigned', '2026-000123', { routeName: 'Sul', stopCount: 1 }),
    ).toBe('Novo roteiro: Sul (1 parada)');
    expect(notificationText('route_assigned', '2026-000123', { routeName: 'Sul' })).toBe(
      'Novo roteiro: Sul',
    );
    expect(notificationText('route_assigned', '2026-000123')).toBe(
      'Novo roteiro a partir de 2026-000123',
    );
  });

  it('includes the step name for workflow_step_entered when provided', () => {
    expect(
      notificationText('workflow_step_entered', '2026-000123', { stepName: 'Vistoria técnica' }),
    ).toBe('Ocorrência 2026-000123: encaminhada para Vistoria técnica');
  });

  it('says for how long the occurrence waits for the utility company (#14)', () => {
    expect(notificationText('utility_pending_reminder', '2026-000123', { daysPending: 15 })).toBe(
      'Ocorrência 2026-000123: pendente da concessionária há 15 dias',
    );
  });

  it('sends the pending and resumed notices to the citizen by push, the reminder to the bell', () => {
    expect(CITIZEN_PUSH_KINDS).toContain('request_pending_utility');
    expect(CITIZEN_PUSH_KINDS).toContain('request_resumed');
    expect(PANEL_NOTIFICATION_KINDS).toContain('utility_pending_reminder');
  });

  it('says whether the completed work order has photos', () => {
    expect(notificationText('work_order_completed', '2026-000123', { withPhotos: true })).toBe(
      'Ocorrência 2026-000123: atividade concluída com fotos',
    );
    expect(notificationText('work_order_completed', '2026-000123', { withPhotos: false })).toBe(
      'Ocorrência 2026-000123: atividade concluída sem fotos',
    );
    expect(notificationText('work_order_completed', '2026-000123')).toBe(
      'Ocorrência 2026-000123: atividade concluída sem fotos',
    );
  });

  it('ignores details for other kinds', () => {
    expect(notificationText('request_in_progress', '1', { withPhotos: true })).toBe(
      'Solicitação 1: em atendimento',
    );
  });
});

describe('push title and completion e-mail', () => {
  it('uses the app name as the push title', () => {
    expect(PUSH_TITLE).toBe('Alô Cidadão');
  });

  it('builds the completion e-mail', () => {
    expect(completionEmail('2026-000123')).toEqual({
      subject: 'Solicitação 2026-000123: concluída',
      text: 'A prefeitura concluiu o atendimento da sua solicitação 2026-000123. Abra o app Alô Cidadão, confira as fotos e diga se o problema foi resolvido. Sem resposta em 7 dias, a solicitação é confirmada automaticamente.',
    });
  });
});

describe('notification kind groups', () => {
  it('has the 17 kinds', () => {
    expect(NOTIFICATION_KINDS).toHaveLength(17);
  });

  it('the field report notice goes to the panel bell (#22)', () => {
    expect(PANEL_NOTIFICATION_KINDS).toContain('field_report_received');
  });

  it('splits the kinds into three groups without overlap', () => {
    const all = [...CITIZEN_PUSH_KINDS, ...AGENT_PUSH_KINDS, ...PANEL_NOTIFICATION_KINDS];
    expect(new Set(all).size).toBe(all.length);
    expect(all.toSorted()).toEqual(NOTIFICATION_KINDS.toSorted());
  });
});

describe('panel notification schemas', () => {
  const item = {
    id: '6f1c1c1e-0000-4000-8000-000000000001',
    kind: 'work_order_completed',
    protocol: '2026-000123',
    text: 'Ocorrência 2026-000123: atividade concluída com fotos',
    occurrenceId: '6f1c1c1e-0000-4000-8000-000000000002',
    workOrderId: null,
    createdAt: '2026-10-29T12:00:00.000Z',
    readAt: null,
  };

  it('accepts an item and the list response', () => {
    expect(panelNotificationSchema.parse(item)).toEqual(item);
    expect(panelNotificationsResponseSchema.parse({ items: [item], unreadCount: 1 })).toEqual({
      items: [item],
      unreadCount: 1,
    });
  });

  it('rejects a kind that is not for the panel', () => {
    expect(
      panelNotificationSchema.safeParse({ ...item, kind: 'request_in_progress' }).success,
    ).toBe(false);
  });
});
