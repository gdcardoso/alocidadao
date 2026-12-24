import type { OccurrenceStatus, RequestStatus, WorkOrderStatus } from '@alocidadao/shared';
import type { BadgeTone } from './Badge';

/**
 * Cor de cada status, a mesma no painel inteiro: neutro enquanto espera a prefeitura ou a
 * concessionária, azul em atendimento, âmbar quando depende do cidadão, verde quando o ciclo fechou.
 */
const TONES: Record<OccurrenceStatus | RequestStatus, BadgeTone> = {
  triage: 'muted',
  open: 'muted',
  in_progress: 'primary',
  pending_utility: 'muted',
  awaiting_confirmation: 'warning',
  completed: 'success',
  rejected: 'muted',
  cancelled: 'muted',
  merged: 'muted',
};

export function statusTone(status: OccurrenceStatus | RequestStatus): BadgeTone {
  return TONES[status];
}

/**
 * Cor da situação da atividade, a mesma do selo no app do agente: o que pede decisão do gestor
 * (impedida, ajuste pedido) se destaca; atribuída e encerradas ficam neutras.
 */
const WORK_ORDER_TONES: Record<WorkOrderStatus, BadgeTone> = {
  assigned: 'muted',
  in_execution: 'primary',
  awaiting_review: 'success',
  rework_requested: 'warning',
  impeded: 'danger',
  completed: 'success',
  cancelled: 'muted',
};

export function workOrderTone(status: WorkOrderStatus): BadgeTone {
  return WORK_ORDER_TONES[status];
}
