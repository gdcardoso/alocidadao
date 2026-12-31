import { z } from 'zod';

/**
 * Ordem das abas de "Minha fila" (#49): pela abertura (o relato mais antigo da ocorrência), pelo
 * nome da etapa atual ou pelo prazo. Cada aba aceita só os critérios que tem.
 */
export const QUEUE_SORTS = ['opened', 'stage', 'due'] as const;
export type QueueSort = (typeof QUEUE_SORTS)[number];

export const sortOrderSchema = z.enum(['asc', 'desc']);
export type SortOrder = z.infer<typeof sortOrderSchema>;

/** Direção do primeiro clique: abertura mais recente; etapa de A a Z; prazo mais próximo. */
export const FIRST_SORT_ORDER: Record<QueueSort, SortOrder> = {
  opened: 'desc',
  stage: 'asc',
  due: 'asc',
};

/** Sem escolha: a abertura mais recente primeiro (RF-01). */
export const DEFAULT_QUEUE_SORT: QueueSortChoice = { sort: 'opened', order: 'desc' };

export interface QueueSortChoice<S extends QueueSort = QueueSort> {
  sort: S;
  order: SortOrder;
}

/** Critérios de cada aba. */
export const STATION_QUEUE_SORTS = ['opened', 'stage', 'due'] as const;
export const TRIAGE_SORTS = ['opened', 'due'] as const;
export const WORK_QUEUE_SORTS = ['opened', 'due'] as const;
export const UTILITY_PENDING_SORTS = ['opened'] as const;

/** Campos `sort` e `order` da querystring de uma aba, com os critérios que ela aceita. */
export function queueSortFields<const S extends readonly [QueueSort, ...QueueSort[]]>(allowed: S) {
  return {
    sort: z.enum(allowed).optional(),
    order: sortOrderSchema.optional(),
  };
}

/** A escolha completa: sem critério, a abertura; sem direção, a do primeiro clique. */
export function resolveQueueSort<S extends QueueSort>(query: {
  sort?: S | undefined;
  order?: SortOrder | undefined;
}): QueueSortChoice<S | 'opened'> {
  const sort = query.sort ?? 'opened';
  return { sort, order: query.order ?? FIRST_SORT_ORDER[sort] };
}
