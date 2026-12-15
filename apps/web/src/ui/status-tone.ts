import type { OccurrenceStatus, RequestStatus } from '@alocidadao/shared';
import type { BadgeTone } from './Badge';

/**
 * Cor de cada status, a mesma no painel inteiro: neutro enquanto espera a prefeitura, azul
 * em atendimento, âmbar quando depende do cidadão, verde quando o ciclo fechou.
 */
const TONES: Record<OccurrenceStatus | RequestStatus, BadgeTone> = {
  triage: 'muted',
  open: 'muted',
  in_progress: 'primary',
  awaiting_confirmation: 'warning',
  completed: 'success',
  rejected: 'muted',
  cancelled: 'muted',
  merged: 'muted',
};

export function statusTone(status: OccurrenceStatus | RequestStatus): BadgeTone {
  return TONES[status];
}
