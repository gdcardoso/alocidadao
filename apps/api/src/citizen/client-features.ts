import {
  CLIENT_FEATURES_HEADER,
  downgradeRequestStatus,
  parseClientFeatures,
  type ClientFeature,
  type OccurrenceStatus,
  type RequestStatus,
} from '@alocidadao/shared';
import type { FastifyRequest } from 'fastify';

/** O que o app que chamou sabe mostrar (`x-client-features`). */
export function clientFeatures(request: FastifyRequest): ReadonlySet<ClientFeature> {
  return parseClientFeatures(request.headers[CLIENT_FEATURES_HEADER]);
}

/** Cartão, resposta da criação ou detalhe com o status que o app entende. */
export function forClient<T extends { status: RequestStatus }>(
  value: T,
  features: ReadonlySet<ClientFeature>,
): T {
  const status = downgradeRequestStatus(value.status, features);
  return status === value.status ? value : { ...value, status };
}

/** Detalhe: o status e cada item do histórico. */
export function detailForClient<
  T extends { status: RequestStatus; timeline: { status: RequestStatus }[] },
>(detail: T, features: ReadonlySet<ClientFeature>): T {
  return {
    ...forClient(detail, features),
    timeline: detail.timeline.map((item) => forClient(item, features)),
  };
}

/** Status da ocorrência próxima (`/citizen/similar`) que o app entende. */
export function occurrenceStatusForClient(
  status: OccurrenceStatus,
  features: ReadonlySet<ClientFeature>,
): 'triage' | 'in_progress' | 'pending_utility' {
  switch (status) {
    case 'pending_utility':
      return features.has('pending-utility') ? 'pending_utility' : 'in_progress';
    case 'triage':
    case 'in_progress':
      return status;
    default:
      // A busca de parecidas só traz ocorrências agrupáveis (CLUSTERABLE_OCCURRENCE_STATUSES).
      throw new Error(`Ocorrência parecida com status inesperado: ${status}`);
  }
}
