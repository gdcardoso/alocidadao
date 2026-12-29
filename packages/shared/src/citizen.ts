import { z } from 'zod';
import {
  ACTIVITY_MODES,
  ZONES,
  citizenAnswerViewSchema,
  citizenFormSchema,
  requestProblemViewSchema,
} from './activity-catalog.js';
import { ICON_GROUPS } from './enums.js';
import { geoPointSchema } from './geo.js';
import { REQUEST_STATUSES, requestStatusSchema, type RequestStatus } from './request-status.js';

const iconGroupSchema = z.enum(ICON_GROUPS);

/**
 * Cabeçalho com o que o app sabe mostrar, separado por vírgula. App sem `pending-utility` (de
 * antes do #14) recebe `in_progress` no lugar de `pending_utility`: o esquema dele recusaria o
 * status novo.
 */
export const CLIENT_FEATURES_HEADER = 'x-client-features';
export const CLIENT_FEATURES = ['pending-utility'] as const;
export type ClientFeature = (typeof CLIENT_FEATURES)[number];

/** Lê o cabeçalho; nomes desconhecidos são ignorados. */
export function parseClientFeatures(
  header: string | readonly string[] | undefined,
): ReadonlySet<ClientFeature> {
  const values = (typeof header === 'string' ? [header] : (header ?? []))
    .flatMap((value) => value.split(','))
    .map((value) => value.trim());
  return new Set(
    values.filter((value): value is ClientFeature =>
      (CLIENT_FEATURES as readonly string[]).includes(value),
    ),
  );
}

/** Status que um app sem a feature entende. */
export function downgradeRequestStatus(
  status: RequestStatus,
  features: ReadonlySet<ClientFeature>,
): RequestStatus {
  return status === 'pending_utility' && !features.has('pending-utility') ? 'in_progress' : status;
}

/**
 * Atividade liberada que o cidadão pode escolher (`id` é o da liberação, em `categories`): os
 * problemas na ordem do select, sem a marca de risco, e o formulário com os links da prefeitura.
 */
export const citizenActivityOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  zones: z.array(z.enum(ZONES)).min(1),
  /** `link_only`: a tela mostra só os links do formulário e não envia nada. */
  mode: z.enum(ACTIVITY_MODES),
  problems: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** O select termina com "Outro" (`problemId: 'other'`). */
  allowOther: z.boolean(),
  form: citizenFormSchema,
});
export type CitizenActivityOption = z.infer<typeof citizenActivityOptionSchema>;

/** Nome antigo da atividade do cidadão (o app ainda chama de tipo ou categoria). */
export const categoryOptionSchema = citizenActivityOptionSchema;
export type CategoryOption = CitizenActivityOption;

export const locateQuerySchema = z.object({
  lat: z.coerce.number().min(-90).max(90),
  lng: z.coerce.number().min(-180).max(180),
});
export type LocateQuery = z.infer<typeof locateQuerySchema>;

export const locateResponseSchema = z.discriminatedUnion('status', [
  z.object({
    status: z.literal('served'),
    tenant: z.object({
      id: z.uuid(),
      displayName: z.string(),
      city: z.string(),
      state: z.string(),
      centralPhone: z.string().nullable(),
    }),
    categories: z.array(categoryOptionSchema),
  }),
  z.object({
    status: z.literal('not_served'),
    municipality: z
      .object({ ibgeCode: z.string(), name: z.string(), state: z.string() })
      .nullable(),
  }),
]);
export type LocateResponse = z.infer<typeof locateResponseSchema>;

export const similarQuerySchema = locateQuerySchema.extend({ categoryId: z.uuid() });
export type SimilarQuery = z.infer<typeof similarQuerySchema>;

/** Ocorrência próxima, da mesma categoria, que o cidadão pode apoiar. */
export const similarOccurrenceSchema = z.object({
  occurrenceId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  distanceM: z.number().int(),
  reportCount: z.number().int(),
  status: z.enum(['triage', 'in_progress', 'pending_utility']),
});
export type SimilarOccurrence = z.infer<typeof similarOccurrenceSchema>;

export const createRequestResponseSchema = z.object({
  requestId: z.uuid(),
  protocol: z.string(),
  status: requestStatusSchema,
  duplicate: z.boolean(),
});
export type CreateRequestResponse = z.infer<typeof createRequestResponseSchema>;

export const REQUEST_LIST_FILTERS = ['all', 'active', 'done'] as const;
export const requestListFilterSchema = z.enum(REQUEST_LIST_FILTERS);
export type RequestListFilter = z.infer<typeof requestListFilterSchema>;

const ACTIVE_STATUSES: readonly RequestStatus[] = [
  'open',
  'in_progress',
  'pending_utility',
  'awaiting_confirmation',
];
const DONE_STATUSES: readonly RequestStatus[] = ['completed', 'cancelled', 'rejected'];

/** Status que cada filtro da lista do cidadão inclui. */
export function requestFilterStatuses(filter: RequestListFilter): readonly RequestStatus[] {
  if (filter === 'active') return ACTIVE_STATUSES;
  if (filter === 'done') return DONE_STATUSES;
  return REQUEST_STATUSES;
}

export const requestCardSchema = z.object({
  id: z.uuid(),
  protocol: z.string(),
  status: requestStatusSchema,
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  createdAt: z.iso.datetime(),
  statusChangedAt: z.iso.datetime(),
  /**
   * A prefeitura saiu do Alô Cidadão (suspensa): a solicitação fica só para leitura. Opcional
   * para o app ler respostas e cache de antes do campo.
   */
  serviceEnded: z.boolean().optional(),
});
export type RequestCard = z.infer<typeof requestCardSchema>;

export const photoViewSchema = z.object({
  /** Id estável da foto (a URL assinada muda a cada pedido): o app guarda a foto por ele (#22). */
  id: z.uuid().optional(),
  url: z.string(),
  takenAt: z.iso.datetime(),
  /** Para o app legendar a foto da contestação. */
  purpose: z.enum(['report', 'contest', 'completion']),
});
export type PhotoView = z.infer<typeof photoViewSchema>;

export const requestDetailSchema = z.object({
  id: z.uuid(),
  protocol: z.string(),
  status: requestStatusSchema,
  statusChangedAt: z.iso.datetime(),
  createdAt: z.iso.datetime(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  description: z.string(),
  /** Problema escolhido na abertura; nulo nas solicitações de antes do catálogo de atividades. */
  problem: requestProblemViewSchema.nullable().default(null),
  /**
   * As respostas da abertura como eram na época (perguntas antigas e formulário), sem a marca de
   * risco. Falta no cache antigo do app.
   */
  answers: z.array(citizenAnswerViewSchema).default([]),
  location: geoPointSchema,
  photos: z.array(photoViewSchema),
  team: z.object({ name: z.string() }).nullable(),
  completion: z
    .object({
      publicNote: z.string().nullable(),
      publishedAt: z.iso.datetime(),
      photos: z.array(photoViewSchema),
    })
    .nullable(),
  rejection: z.object({ reason: z.string().nullable(), at: z.iso.datetime() }).nullable(),
  /** Prefeitura suspensa: nome e telefone da central para o aviso. Opcional, como no cartão. */
  serviceEnded: z
    .object({ tenantName: z.string(), centralPhone: z.string().nullable() })
    .nullable()
    .optional(),
  timeline: z.array(
    z.object({
      status: requestStatusSchema,
      at: z.iso.datetime(),
      stationName: z.string().nullable().optional(),
      publicComment: z.string().nullable().optional(),
    }),
  ),
});
export type RequestDetail = z.infer<typeof requestDetailSchema>;

/** Corpo de cancelar e confirmar. */
export const requestActionBodySchema = z.object({ clientActionId: z.uuid() });
export type RequestActionBody = z.infer<typeof requestActionBodySchema>;

export const contestBodySchema = z.object({
  clientActionId: z.uuid(),
  comment: z.string().trim().min(3).max(1000),
  photoKeys: z.array(z.string().min(1)).max(3),
});
export type ContestBody = z.infer<typeof contestBodySchema>;

export const cityInterestBodySchema = z.object({ ibgeCode: z.string().regex(/^[0-9]{7}$/) });
export type CityInterestBody = z.infer<typeof cityInterestBodySchema>;

export const uploadResponseSchema = z.object({
  key: z.string(),
  url: z.string(),
  headers: z.record(z.string(), z.string()),
});
export type UploadResponse = z.infer<typeof uploadResponseSchema>;
