import { z } from 'zod';
import { requestAnswerViewSchema, requestProblemViewSchema } from './activity-catalog.js';
import { photoViewSchema } from './citizen.js';
import { ICON_GROUPS } from './enums.js';
import { geoPointSchema } from './geo.js';
import { workOrderStatusSchema } from './work-order-status.js';

/** Máximo de fotos ao relatar um impedimento. */
export const MAX_PHOTOS_PER_IMPEDIMENT = 1;

/** Distância até a ocorrência, em metros, abaixo da qual o agente "está no local". */
export const AGENT_NEAR_SITE_M = 100;

export const IMPEDIMENT_REASONS = [
  'missing_material',
  'inaccessible',
  'needs_other_team',
  'not_municipal',
  'utility_leak',
  'other',
] as const;
export const impedimentReasonSchema = z.enum(IMPEDIMENT_REASONS);
export type ImpedimentReason = z.infer<typeof impedimentReasonSchema>;

export const IMPEDIMENT_REASON_LABELS: Record<ImpedimentReason, string> = {
  missing_material: 'Falta material ou equipamento',
  inaccessible: 'Local inacessível',
  needs_other_team: 'Precisa de outra equipe',
  not_municipal: 'Não é da prefeitura',
  // Concessionária de qualquer serviço (água, esgoto, energia): a iluminação também cai aqui (M08).
  utility_leak: 'Depende da concessionária (água, esgoto, energia)',
  other: 'Outro motivo',
};

export const REWORK_REASONS = ['new_photos', 'new_note', 'return_to_site'] as const;
export const reworkReasonSchema = z.enum(REWORK_REASONS);
export type ReworkReason = z.infer<typeof reworkReasonSchema>;

export const reworkDetailsSchema = z.object({
  reasons: z.array(reworkReasonSchema).min(1),
  discardedPhotoIds: z.array(z.uuid()),
});
export type ReworkDetails = z.infer<typeof reworkDetailsSchema>;

/** Posição lida no aparelho, com a precisão informada pelo GPS. */
export const deviceLocationSchema = geoPointSchema.extend({
  accuracyM: z.number().nonnegative().nullable(),
});
export type DeviceLocation = z.infer<typeof deviceLocationSchema>;

/** O roteiro de uma atividade (#13), no cartão do agente: nome, posição de visita e total de paradas. */
export const agentRouteRefSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  position: z.number().int(),
  total: z.number().int(),
});
export type AgentRouteRef = z.infer<typeof agentRouteRefSchema>;

/** Cartão da atividade na lista do agente. */
export const agentWorkOrderCardSchema = z.object({
  id: z.uuid(),
  tenantId: z.uuid(),
  status: workOrderStatusSchema,
  protocol: z.string(),
  categoryName: z.string(),
  categoryIcon: z.string().nullable(),
  categoryGroup: z.enum(ICON_GROUPS),
  /**
   * Problema escolhido no relato mais antigo (catálogo de atividades, RF-38); nulo sem problema
   * ou em solicitação antiga, e ausente em servidor e cache antigos.
   */
  problemName: z.string().nullable().optional(),
  address: z.string().nullable(),
  location: geoPointSchema,
  teamName: z.string(),
  reportCount: z.number().int(),
  dueAt: z.iso.datetime().nullable(),
  assignedAt: z.iso.datetime(),
  statusChangedAt: z.iso.datetime(),
  /** Parada de roteiro (#13); ausente em servidor antigo e nula na atividade avulsa. */
  route: agentRouteRefSchema.nullable().optional(),
  /** Retorno: a atividade nasceu de uma contestação do cidadão (M03); ausente em cache antigo. */
  contested: z.boolean().optional(),
});
export type AgentWorkOrderCard = z.infer<typeof agentWorkOrderCardSchema>;

/** Detalhe da atividade para o agente (nunca traz dados pessoais de cidadãos). */
export const agentWorkOrderDetailSchema = agentWorkOrderCardSchema.extend({
  managerInstructions: z.string().nullable(),
  assignedBy: z.object({ name: z.string(), departmentName: z.string() }).nullable(),
  reports: z.array(
    z.object({
      description: z.string(),
      createdAt: z.iso.datetime(),
      /** Problema escolhido na abertura; nulo nas solicitações de antes do catálogo de atividades. */
      problem: requestProblemViewSchema.nullable().default(null),
      /** Respostas da abertura (perguntas antigas e formulário), com a marca de risco. */
      answers: z.array(requestAnswerViewSchema).default([]),
      /** O cidadão pediu anonimato (o detalhe do agente nunca traz quem relatou, RF-32). */
      anonymous: z.boolean().default(false),
    }),
  ),
  photos: z.array(photoViewSchema),
  citizenCount: z.number().int(),
  rework: z
    .object({
      reasons: z.array(reworkReasonSchema),
      message: z.string(),
      byName: z.string().nullable(),
      departmentName: z.string().nullable(),
      at: z.iso.datetime(),
    })
    .nullable(),
  previousNote: z.string().nullable(),
  /**
   * Retorno (M03): a contestação que deu origem a esta atividade. `comment` é o texto do cidadão
   * (sem nada que o identifique); `previousNote`, o relato do agente no atendimento contestado.
   */
  contest: z
    .object({
      at: z.iso.datetime(),
      comment: z.string().nullable(),
      previousNote: z.string().nullable(),
    })
    .nullable()
    .optional(),
});
export type AgentWorkOrderDetail = z.infer<typeof agentWorkOrderDetailSchema>;

/** Corpo das ações do gestor na rota de desenvolvimento (o painel real vem no Plano 5). */
export const devManagerActionBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('request_rework'),
    reasons: reworkDetailsSchema.shape.reasons,
    message: z.string().trim().min(3).max(1000),
    discardedPhotoIds: reworkDetailsSchema.shape.discardedPhotoIds,
  }),
  z.object({ action: z.literal('reschedule'), dueAt: z.iso.datetime().nullable() }),
]);
export type DevManagerActionBody = z.infer<typeof devManagerActionBodySchema>;
