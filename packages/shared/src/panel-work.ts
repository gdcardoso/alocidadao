import { z } from 'zod';
import { impedimentReasonSchema, reworkReasonSchema, type ReworkReason } from './agent.js';
import { requestAnswerViewSchema, requestProblemViewSchema } from './activity-catalog.js';
import { ICON_GROUPS } from './enums.js';
import { UTILITY_PENDING_SORTS, WORK_QUEUE_SORTS, queueSortFields } from './queue-sort.js';
import { requestStatusSchema } from './request-status.js';
import {
  assignBodySchema,
  mapDaysSchema,
  neighborhoodFilterSchema,
  workOrderOfflineSchema,
} from './panel.js';
import { ACTIVE_WORK_ORDER_STATUSES, workOrderStatusSchema } from './work-order-status.js';

/** Itens da fila de revisão e de impedimentos. */
export const QUEUE_LIMIT = 200;
/** Horas na fila de revisão a partir das quais a espera fica em destaque. */
export const REVIEW_LATE_HOURS = 24;
export const PUBLIC_NOTE_MIN = 10;
export const PUBLIC_NOTE_MAX = 1000;
export const REWORK_MESSAGE_MIN = 3;
export const REWORK_MESSAGE_MAX = 1000;
export const REQUESTS_PAGE_SIZE = 50;
export const IN_PROGRESS_LIMIT = 200;

export const REWORK_REASON_LABELS: Record<ReworkReason, string> = {
  new_photos: 'Tirar novas fotos',
  new_note: 'Corrigir o relato',
  return_to_site: 'Voltar ao local: serviço incompleto',
};

const iconGroupSchema = z.enum(ICON_GROUPS);

export const workQueueItemSchema = z.object({
  workOrderId: z.uuid(),
  occurrenceId: z.uuid(),
  /** Protocolo do relato mais antigo, como nas outras filas (J07); null se todos cancelados. */
  protocol: z.string().nullable().default(null),
  /** Abertura: o relato não cancelado mais antigo (#49); null se todos cancelados. */
  openedAt: z.iso.datetime().nullable().default(null),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  departmentName: z.string(),
  teamName: z.string(),
  statusSince: z.iso.datetime(),
  /** Prazo atual da ocorrência (relógio único do painel); null sem prazo. */
  dueAt: z.iso.datetime().nullable().default(null),
  impedimentReason: impedimentReasonSchema.nullable(),
  /** Algum relato ativo da ocorrência indicou risco nas perguntas da abertura (#11). */
  hasRisk: z.boolean().default(false),
});
export type WorkQueueItem = z.infer<typeof workQueueItemSchema>;

export const workQueueQuerySchema = z.object(queueSortFields(WORK_QUEUE_SORTS));
export type WorkQueueQuery = z.infer<typeof workQueueQuerySchema>;

export const utilityPendingQuerySchema = z.object(queueSortFields(UTILITY_PENDING_SORTS));
export type UtilityPendingQuery = z.infer<typeof utilityPendingQuerySchema>;

export const workQueueResponseSchema = z.object({
  total: z.number().int(),
  items: z.array(workQueueItemSchema),
});
export type WorkQueueResponse = z.infer<typeof workQueueResponseSchema>;

/** Cabeçalho comum do detalhe de revisão e de impedimento. */
export const workOrderHeaderSchema = z.object({
  workOrderId: z.uuid(),
  occurrenceId: z.uuid(),
  status: workOrderStatusSchema,
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  categoryId: z.uuid(),
  departmentName: z.string(),
  defaultDeadlineDays: z.number().int(),
  address: z.string().nullable(),
  teamId: z.uuid(),
  teamName: z.string(),
  agentName: z.string().nullable(),
  eventAt: z.iso.datetime(),
  distanceM: z.number().nullable(),
  activeRequestCount: z.number().int(),
  managerInstructions: z.string().nullable(),
  /** Selo "Registrado sem internet"; null quando a ação chegou na hora. */
  offline: workOrderOfflineSchema.nullable().optional(),
});
export type WorkOrderHeader = z.infer<typeof workOrderHeaderSchema>;

/** Relato de cidadão mostrado ao gestor: texto, protocolo, data e a primeira foto (ou null). */
export const citizenReportSchema = z.object({
  protocol: z.string(),
  description: z.string(),
  createdAt: z.iso.datetime(),
  photoUrl: z.string().nullable(),
  /** Problema escolhido na abertura; nulo nas solicitações de antes do catálogo de atividades. */
  problem: requestProblemViewSchema.nullable().default(null),
  /** Respostas da abertura (perguntas antigas e formulário) como eram na época. */
  answers: z.array(requestAnswerViewSchema).default([]),
  /** O cidadão pediu anonimato: a tela mostra "Cidadão anônimo" (RF-32). */
  anonymous: z.boolean().default(false),
});
export type CitizenReport = z.infer<typeof citizenReportSchema>;

export const reviewDetailSchema = workOrderHeaderSchema.extend({
  agentNote: z.string().nullable(),
  pendingPhotos: z.array(z.object({ id: z.uuid(), url: z.string() })),
  /**
   * Os relatos da ocorrência (o "antes"), para o gestor comparar com o serviço: texto, protocolo
   * e a primeira foto de cada um (null sem foto ou sem armazenamento).
   */
  citizenReports: z.array(citizenReportSchema),
});
export type ReviewDetail = z.infer<typeof reviewDetailSchema>;

export const impedimentDetailSchema = workOrderHeaderSchema.extend({
  reason: impedimentReasonSchema.nullable(),
  note: z.string().nullable(),
  photoUrl: z.string().nullable(),
  /** O que os cidadãos relataram: quem recusa escreve o motivo vendo isto. */
  citizenReports: z.array(citizenReportSchema),
});
export type ImpedimentDetail = z.infer<typeof impedimentDetailSchema>;

const uniqueIds = (ids: string[]) => new Set(ids).size === ids.length;

export const publishBodySchema = z.object({
  publicNote: z.string().trim().min(PUBLIC_NOTE_MIN).max(PUBLIC_NOTE_MAX),
  publishedPhotoIds: z.array(z.uuid()).refine(uniqueIds, { message: 'Fotos repetidas' }),
});
export type PublishBody = z.infer<typeof publishBodySchema>;

export const reworkBodySchema = z.object({
  reasons: z
    .array(reworkReasonSchema)
    .min(1)
    .refine((reasons) => new Set(reasons).size === reasons.length, {
      message: 'Motivos repetidos',
    }),
  discardedPhotoIds: z.array(z.uuid()).refine(uniqueIds, { message: 'Fotos repetidas' }),
  message: z.string().trim().min(REWORK_MESSAGE_MIN).max(REWORK_MESSAGE_MAX),
});
export type ReworkBody = z.infer<typeof reworkBodySchema>;

/**
 * Status em que o gestor pode reatribuir a atividade ou mudar o prazo: antes de o agente
 * começar (`assigned`), com ajuste pedido e com impedimento.
 */
export const REDIRECTABLE_WORK_ORDER_STATUSES = [
  'assigned',
  'rework_requested',
  'impeded',
] as const;
export const redirectableWorkOrderStatusSchema = z.enum(REDIRECTABLE_WORK_ORDER_STATUSES);
export type RedirectableWorkOrderStatus = z.infer<typeof redirectableWorkOrderStatusSchema>;

/**
 * `expectedStatus`: o status que a tela mostrava. Se a atividade mudou nesse meio tempo (outra
 * pessoa decidiu, o agente começou), a API responde 409 em vez de aplicar sobre o estado novo.
 */
const expectedStatus = { expectedStatus: redirectableWorkOrderStatusSchema.optional() };

export const reassignBodySchema = assignBodySchema.extend(expectedStatus);
export type ReassignBody = z.infer<typeof reassignBodySchema>;

export const rescheduleBodySchema = z.object({ dueDate: z.iso.date(), ...expectedStatus });
export type RescheduleBody = z.infer<typeof rescheduleBodySchema>;

export const workOrderResultSchema = z.object({
  workOrderId: z.uuid(),
  status: workOrderStatusSchema,
});
export type WorkOrderResult = z.infer<typeof workOrderResultSchema>;

export const inProgressRowSchema = z.object({
  occurrenceId: z.uuid(),
  protocol: z.string(),
  categoryId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  teamName: z.string(),
  workOrderStatus: workOrderStatusSchema,
  dueAt: z.iso.datetime().nullable(),
  statusSince: z.iso.datetime(),
  /** Roteiro de que a atividade é parada (#13); `null` para a avulsa. */
  route: z
    .object({
      id: z.uuid(),
      name: z.string(),
      stopNumber: z.number().int(),
      stopCount: z.number().int(),
    })
    .nullable()
    .optional(),
});
export type InProgressRow = z.infer<typeof inProgressRowSchema>;

export const inProgressQuerySchema = z.object({
  categoryId: z.uuid().optional(),
  neighborhood: neighborhoodFilterSchema,
  workOrderStatus: workOrderStatusSchema
    .refine((status) => ACTIVE_WORK_ORDER_STATUSES.includes(status), {
      message: 'Só atividades ativas',
    })
    .optional(),
});
export type InProgressQuery = z.infer<typeof inProgressQuerySchema>;

export const inProgressResponseSchema = z.object({
  total: z.number().int(),
  items: z.array(inProgressRowSchema),
});
export type InProgressResponse = z.infer<typeof inProgressResponseSchema>;

/** Aba "Concessionária" (#14): ocorrências pendentes no alcance, mais antigas primeiro. */
export const utilityPendingItemSchema = z.object({
  occurrenceId: z.uuid(),
  protocol: z.string(),
  categoryId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  departmentName: z.string().nullable(),
  /** Entrada na etapa da pendência. */
  pendingSince: z.iso.datetime(),
  /** Abertura: o relato não cancelado mais antigo da ocorrência (#49). */
  openedAt: z.iso.datetime(),
  requestCount: z.number().int(),
});
export type UtilityPendingItem = z.infer<typeof utilityPendingItemSchema>;

export const utilityPendingResponseSchema = z.object({
  total: z.number().int(),
  items: z.array(utilityPendingItemSchema),
});
export type UtilityPendingResponse = z.infer<typeof utilityPendingResponseSchema>;

export const requestRowSchema = z.object({
  requestId: z.uuid(),
  occurrenceId: z.uuid(),
  protocol: z.string(),
  /** Para o filtro de categoria da lista. */
  categoryId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  status: requestStatusSchema,
  createdAt: z.iso.datetime(),
  /** Esta solicitação indicou risco nas perguntas da abertura (#11). */
  hasRisk: z.boolean().default(false),
});
export type RequestRow = z.infer<typeof requestRowSchema>;

export const requestListQuerySchema = z.object({
  status: requestStatusSchema.optional(),
  categoryId: z.uuid().optional(),
  neighborhood: neighborhoodFilterSchema,
  days: mapDaysSchema,
  q: z.string().max(200).default(''),
  /** Na query string a página vem como texto. */
  page: z
    .preprocess(
      (value) => (typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value),
      z.number().int().min(1),
    )
    .default(1),
});
export type RequestListQuery = z.infer<typeof requestListQuerySchema>;

export const requestListResponseSchema = z.object({
  total: z.number().int(),
  page: z.number().int(),
  pageSize: z.number().int(),
  items: z.array(requestRowSchema),
});
export type RequestListResponse = z.infer<typeof requestListResponseSchema>;

/** A revisão está atrasada quando a atividade espera `REVIEW_LATE_HOURS` ou mais. */
export function isReviewLate(statusSince: Date, now: Date): boolean {
  return now.getTime() - statusSince.getTime() >= REVIEW_LATE_HOURS * 3_600_000;
}

export const categoryOptionsResponseSchema = z.object({
  items: z.array(
    z.object({
      id: z.uuid(),
      name: z.string(),
      /** Inativa não aceita reclassificar (a API responde `category_unavailable`). */
      active: z.boolean().default(true),
      /**
       * Fluxo que uma ocorrência desta categoria segue (o vinculado com versão publicada ou o
       * padrão da prefeitura): o Reclassificar compara com o da ocorrência para dizer o efeito.
       */
      workflowId: z.uuid().nullable().default(null),
      workflowName: z.string().nullable().default(null),
    }),
  ),
});
export type CategoryOptionsResponse = z.infer<typeof categoryOptionsResponseSchema>;
