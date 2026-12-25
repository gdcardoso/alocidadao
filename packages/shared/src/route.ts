import { z } from 'zod';
import { ICON_GROUPS } from './enums.js';
import { geoPointSchema } from './geo.js';
import { assignBodySchema, triageRowSchema } from './panel.js';
import type { WorkOrderStatus } from './work-order-status.js';

// Roteiros (#13): relatos próximos da Triagem atribuídos de uma vez à mesma equipe, em ordem de
// visita. Cada parada é uma atividade normal; o andamento é derivado do status delas.

export const ROUTE_MIN_STOPS = 2;
export const ROUTE_MAX_STOPS = 25;
export const ROUTE_NAME_MAX = 80;
/** Raios de "Selecionar próximos", em metros. */
export const NEARBY_RADII = [200, 500, 1000] as const;
export type NearbyRadius = (typeof NEARBY_RADII)[number];

const uniqueIds = (ids: readonly string[]) => new Set(ids).size === ids.length;

// ── Montar ──

export const nearbyQuerySchema = z.object({
  occurrenceId: z.uuid(),
  radius: z.coerce
    .number()
    .refine((value): value is NearbyRadius => (NEARBY_RADII as readonly number[]).includes(value), {
      message: 'Raio fora das opções',
    }),
});
export type NearbyQuery = z.infer<typeof nearbyQuerySchema>;

/** Relatos da Triagem perto do aberto (ele incluído), do mais perto ao mais longe. */
export const nearbyResponseSchema = z.object({
  items: z.array(triageRowSchema.extend({ distanceM: z.number().nonnegative() })),
});
export type NearbyResponse = z.infer<typeof nearbyResponseSchema>;

export const createRouteBodySchema = assignBodySchema.extend({
  name: z.string().trim().min(1).max(ROUTE_NAME_MAX),
  /** Ocorrências na ordem de visita confirmada pelo gestor. */
  stops: z
    // Minúsculas: a repetição e a ordem de trava comparam o texto como o Postgres compara o uuid.
    .array(z.uuid().transform((id) => id.toLowerCase()))
    .min(ROUTE_MIN_STOPS)
    .max(ROUTE_MAX_STOPS)
    .refine(uniqueIds, { message: 'Parada repetida' }),
});
export type CreateRouteBody = z.infer<typeof createRouteBodySchema>;

export const createRouteResponseSchema = z.object({
  routeId: z.uuid(),
  workOrderIds: z.array(z.uuid()),
});
export type CreateRouteResponse = z.infer<typeof createRouteResponseSchema>;

/** Paradas que deixaram de estar disponíveis entre a seleção e a confirmação (409). */
export const routeUnavailableStopSchema = z.object({ occurrenceId: z.uuid(), code: z.string() });
export type RouteUnavailableStop = z.infer<typeof routeUnavailableStopSchema>;

/** Erro das rotas de roteiro: o código e, no 409, as paradas indisponíveis. */
export const routeErrorSchema = z.object({
  code: z.string(),
  unavailable: z.array(routeUnavailableStopSchema).optional(),
});
export type RouteError = z.infer<typeof routeErrorSchema>;

// ── Estado das paradas ──

export const ROUTE_STOP_STATES = ['pending', 'done', 'impeded', 'left', 'removed'] as const;
export const routeStopStateSchema = z.enum(ROUTE_STOP_STATES);
export type RouteStopState = z.infer<typeof routeStopStateSchema>;

export const ROUTE_STOP_STATE_LABELS: Record<RouteStopState, string> = {
  pending: 'Pendente',
  done: 'Concluída',
  impeded: 'Com impedimento',
  left: 'Saiu do roteiro',
  removed: 'Tirada do roteiro',
};

/**
 * Estado da parada pela atividade. Concluída é o que o agente terminou (aguardando revisão ou já
 * publicada); ajuste pedido volta a ser pendente. Cancelada sai do roteiro (recusa, reatribuição...).
 */
export function deriveStopState(
  status: WorkOrderStatus,
  removedAt: string | Date | null,
): RouteStopState {
  if (removedAt !== null) return 'removed';
  switch (status) {
    case 'cancelled':
      return 'left';
    case 'impeded':
      return 'impeded';
    case 'awaiting_review':
    case 'completed':
      return 'done';
    case 'assigned':
    case 'in_execution':
    case 'rework_requested':
      return 'pending';
  }
}

export interface RouteProgress {
  /** Paradas que seguem no roteiro: concluídas, pendentes e com impedimento. */
  total: number;
  done: number;
  pending: number;
  impeded: number;
  /** Saíram por outro caminho ou foram tiradas pelo gestor. */
  left: number;
  /** Encerrado: nenhuma parada pendente. */
  closed: boolean;
}

export function routeProgress(states: readonly RouteStopState[]): RouteProgress {
  const count = (state: RouteStopState) => states.filter((value) => value === state).length;
  const done = count('done');
  const pending = count('pending');
  const impeded = count('impeded');
  return {
    total: done + pending + impeded,
    done,
    pending,
    impeded,
    left: count('left') + count('removed'),
    closed: pending === 0,
  };
}

/** "3 de 7 concluídas · 1 com impedimento". */
export function routeProgressText(progress: RouteProgress): string {
  const parts = [
    `${progress.done} de ${progress.total} ${progress.done === 1 ? 'concluída' : 'concluídas'}`,
  ];
  if (progress.impeded > 0) parts.push(`${progress.impeded} com impedimento`);
  return parts.join(' · ');
}

// ── Acompanhar ──

export const routeListQuerySchema = z.object({
  state: z.enum(['open', 'closed']).default('open'),
});
export type RouteListQuery = z.infer<typeof routeListQuerySchema>;

export const routeRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  teamId: z.uuid(),
  teamName: z.string(),
  departmentId: z.uuid(),
  departmentName: z.string(),
  dueAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  createdByName: z.string(),
  total: z.number().int(),
  done: z.number().int(),
  pending: z.number().int(),
  impeded: z.number().int(),
  left: z.number().int(),
  closed: z.boolean(),
  /** Alguma parada ainda no roteiro (não tirada nem cancelada) indicou risco (#11). */
  hasRisk: z.boolean().default(false),
});
export type RouteRow = z.infer<typeof routeRowSchema>;

export const routeListResponseSchema = z.object({ items: z.array(routeRowSchema) });
export type RouteListResponse = z.infer<typeof routeListResponseSchema>;

export const routeStopSchema = z.object({
  position: z.number().int(),
  occurrenceId: z.uuid(),
  workOrderId: z.uuid(),
  protocol: z.string(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: z.enum(ICON_GROUPS),
  address: z.string().nullable(),
  location: geoPointSchema,
  hasRisk: z.boolean(),
  state: routeStopStateSchema,
  /** Por que saiu (comentário do cancelamento), quando `left`. */
  leftReason: z.string().nullable(),
  /** O gestor pode abrir a gaveta do relato (escopo da secretaria). */
  canOpen: z.boolean(),
});
export type RouteStop = z.infer<typeof routeStopSchema>;

export const routeDetailSchema = routeRowSchema.extend({
  instructions: z.string().nullable(),
  stops: z.array(routeStopSchema),
});
export type RouteDetail = z.infer<typeof routeDetailSchema>;

/** Nova ordem das paradas pendentes (as demais ficam onde estão). */
export const reorderRouteBodySchema = z.object({
  workOrderIds: z
    .array(z.uuid().transform((id) => id.toLowerCase()))
    .min(1)
    .max(ROUTE_MAX_STOPS)
    .refine(uniqueIds, { message: 'Parada repetida' }),
});
export type ReorderRouteBody = z.infer<typeof reorderRouteBodySchema>;
