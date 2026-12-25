import { z } from 'zod';
import { occurrenceStatusSchema, type OccurrenceStatus } from './occurrence-status.js';

/** Avisos do sistema: o tipo diz para quem vai, por qual canal e qual é o texto. */
export const NOTIFICATION_KINDS = [
  'request_in_progress',
  'request_rejected',
  'request_awaiting_confirmation',
  'request_reopened',
  'request_pending_utility',
  'request_resumed',
  'work_order_assigned',
  'work_order_rework',
  'work_order_completed',
  'work_order_impeded',
  'request_contested',
  'occurrence_new',
  'request_cancelled',
  'workflow_step_entered',
  'utility_pending_reminder',
  'field_report_received',
  'route_assigned',
] as const;

export const notificationKindSchema = z.enum(NOTIFICATION_KINDS);
export type NotificationKind = z.infer<typeof notificationKindSchema>;

/** Avisos por push ao cidadão (`request_awaiting_confirmation` também vai por e-mail). */
export const CITIZEN_PUSH_KINDS = [
  'request_in_progress',
  'request_rejected',
  'request_awaiting_confirmation',
  'request_reopened',
  'request_pending_utility',
  'request_resumed',
] as const satisfies readonly NotificationKind[];

/** Avisos por push aos agentes da equipe da atividade. */
export const AGENT_PUSH_KINDS = [
  'work_order_assigned',
  'work_order_rework',
  'route_assigned',
] as const satisfies readonly NotificationKind[];

/** Avisos do sino do painel, para gestores e admins. */
export const PANEL_NOTIFICATION_KINDS = [
  'work_order_completed',
  'work_order_impeded',
  'request_contested',
  'occurrence_new',
  'request_cancelled',
  'workflow_step_entered',
  'utility_pending_reminder',
  'field_report_received',
] as const satisfies readonly NotificationKind[];

/** Título de todo push. */
export const PUSH_TITLE = 'Alô Cidadão';

/**
 * Texto do aviso. `details.withPhotos` vale para `work_order_completed`; `stepName` para
 * `workflow_step_entered`; `daysPending` para `utility_pending_reminder`; `routeName` e
 * `stopCount` para `route_assigned`.
 */
export function notificationText(
  kind: NotificationKind,
  protocol: string,
  details?: {
    withPhotos?: boolean;
    stepName?: string;
    departmentName?: string;
    daysPending?: number;
    routeName?: string;
    stopCount?: number;
  },
): string {
  switch (kind) {
    case 'request_in_progress':
      return `Solicitação ${protocol}: em atendimento`;
    case 'request_rejected':
      return `Solicitação ${protocol}: recusada. Veja o motivo no app`;
    case 'request_awaiting_confirmation':
      return `Solicitação ${protocol}: concluída. Confira as fotos`;
    case 'request_reopened':
      return `Solicitação ${protocol}: voltou para análise`;
    case 'request_pending_utility':
      return `Solicitação ${protocol}: aguardando a concessionária de água e esgoto`;
    case 'request_resumed':
      return `Solicitação ${protocol}: atendimento retomado`;
    case 'work_order_assigned':
      return `Nova atividade: ${protocol}`;
    case 'work_order_rework':
      return `Ajuste pedido: ${protocol}`;
    case 'route_assigned':
      // O protocolo é o da 1ª parada; o texto fala do roteiro (#13).
      if (!details?.routeName) return `Novo roteiro a partir de ${protocol}`;
      if (details.stopCount === undefined) return `Novo roteiro: ${details.routeName}`;
      return `Novo roteiro: ${details.routeName} (${details.stopCount} ${details.stopCount === 1 ? 'parada' : 'paradas'})`;
    // Daqui para baixo, avisos do sino do painel: falam em ocorrência e relato
    // (docs/design-system.md, Vocabulário do painel). Os de cima vão ao cidadão.
    case 'work_order_completed':
      return details?.withPhotos
        ? `Ocorrência ${protocol}: atividade concluída com fotos`
        : `Ocorrência ${protocol}: atividade concluída sem fotos`;
    case 'work_order_impeded':
      return `Ocorrência ${protocol}: impedimento registrado`;
    case 'request_contested':
      return `Relato ${protocol}: contestado pelo cidadão`;
    case 'occurrence_new':
      return `Ocorrência ${protocol}: chegou na triagem`;
    case 'request_cancelled':
      return `Relato ${protocol}: cancelado pelo cidadão`;
    case 'workflow_step_entered':
      return details?.stepName
        ? `Ocorrência ${protocol}: encaminhada para ${details.stepName}`
        : `Ocorrência ${protocol}: encaminhada para a sua secretaria`;
    case 'utility_pending_reminder':
      return details?.daysPending
        ? `Ocorrência ${protocol}: pendente da concessionária há ${details.daysPending} dias`
        : `Ocorrência ${protocol}: segue pendente da concessionária`;
    case 'field_report_received':
      return `Ocorrência ${protocol}: registro de campo chegou depois de a atividade mudar`;
  }
}

/** Texto alternativo da foto do serviço no e-mail de conclusão (#11). */
export const COMPLETION_PHOTO_ALT = 'Foto do serviço concluído';

/** Rótulo do botão que abre a solicitação no app, no e-mail de conclusão (#11). */
export const COMPLETION_OPEN_LABEL = 'Abrir a solicitação no app';

/** E-mail da conclusão: assunto e texto (o HTML com a foto é montado na API). */
export function completionEmail(protocol: string): { subject: string; text: string } {
  return {
    subject: `Solicitação ${protocol}: concluída`,
    text: `A prefeitura concluiu o atendimento da sua solicitação ${protocol}. Abra o app Alô Cidadão, confira as fotos e diga se o problema foi resolvido. Sem resposta em 7 dias, a solicitação é confirmada automaticamente.`,
  };
}

/**
 * Ocorrência encerrada: o aviso dela fica no histórico do sino, sem pedir ação nem contar no
 * número de não lidos.
 */
export const CLOSED_OCCURRENCE_STATUSES = [
  'completed',
  'rejected',
  'cancelled',
  'merged',
] as const satisfies readonly OccurrenceStatus[];

export const panelNotificationSchema = z.object({
  id: z.uuid(),
  kind: z.enum(PANEL_NOTIFICATION_KINDS),
  protocol: z.string(),
  text: z.string(),
  occurrenceId: z.uuid(),
  workOrderId: z.uuid().nullable(),
  createdAt: z.string(),
  readAt: z.string().nullable(),
  /** A situação de agora da ocorrência: concluída, recusada ou cancelada não pede mais ação. */
  occurrenceStatus: occurrenceStatusSchema.nullable().optional(),
});
export type PanelNotification = z.infer<typeof panelNotificationSchema>;

export const panelNotificationsResponseSchema = z.object({
  items: z.array(panelNotificationSchema),
  /** Não lidos de ocorrências ainda abertas (os de encerradas não pedem ação). */
  unreadCount: z.number().int().min(0),
});
export type PanelNotificationsResponse = z.infer<typeof panelNotificationsResponseSchema>;
