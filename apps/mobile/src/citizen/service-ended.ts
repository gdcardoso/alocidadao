import type { RequestStatus } from '@alocidadao/shared';

// Prefeitura que saiu do Alô Cidadão (suspensa), sem nada nativo (testável em Node).

/** Status em que a prefeitura ainda tinha algo a fazer: são os que o fim do serviço afeta. */
const IN_PROGRESS_STATUSES: readonly RequestStatus[] = [
  'open',
  'in_progress',
  'pending_utility',
  'awaiting_confirmation',
];

/** Solicitação em andamento de prefeitura que saiu do Alô Cidadão: fica só para leitura. */
export function serviceEndedFor(status: RequestStatus, serviceEnded: boolean | undefined): boolean {
  return serviceEnded === true && IN_PROGRESS_STATUSES.includes(status);
}
