import { z } from 'zod';
import { impedimentReasonSchema, reworkReasonSchema } from './agent.js';
import { requestAnswerViewSchema, requestProblemViewSchema } from './activity-catalog.js';
import { DEADLINE_FILTERS, DEADLINE_STATUSES } from './deadline.js';
import { ICON_GROUPS } from './enums.js';
import { geoPointSchema } from './geo.js';
import { TRIAGE_SORTS, queueSortFields } from './queue-sort.js';
import { occurrenceStatusSchema, type OccurrenceStatus } from './occurrence-status.js';
import { agentFieldActionSchema } from './schemas.js';
import { workOrderStatusSchema } from './work-order-status.js';

/**
 * Ação do agente registrada sem internet (#22): quando chegou ao servidor e se a hora do celular
 * foi desconsiderada (no futuro ou antes do evento anterior), caso em que vale a chegada.
 */
export const workOrderOfflineSchema = z.object({
  receivedAt: z.iso.datetime(),
  fieldTimeAdjusted: z.boolean(),
});
export type WorkOrderOffline = z.infer<typeof workOrderOfflineSchema>;

export const PANEL_ROLES = ['manager', 'tenant_admin'] as const;
export type PanelRole = (typeof PANEL_ROLES)[number];

export const PANEL_OCCURRENCE_STATUS_LABELS: Record<OccurrenceStatus, string> = {
  triage: 'Na triagem',
  in_progress: 'Em atendimento',
  pending_utility: 'Pendente (concessionária)',
  awaiting_confirmation: 'Aguardando confirmação',
  completed: 'Concluída',
  rejected: 'Recusada',
  merged: 'Juntada',
  cancelled: 'Cancelada',
};

/** Horas em triagem a partir das quais o "Aberta há" fica em destaque. */
export const TRIAGE_LATE_HOURS = 72;
export const REJECT_REASON_MIN = 10;
export const REJECT_REASON_MAX = 500;
export const MANAGER_INSTRUCTIONS_MAX = 1000;
export const PANEL_SEARCH_LIMIT = 10;
export const TRIAGE_LIMIT = 200;
export const MAX_SUGGESTIONS = 3;

const iconGroupSchema = z.enum(ICON_GROUPS);

export const panelContextSchema = z.object({
  tenant: z.object({
    id: z.uuid(),
    displayName: z.string(),
    status: z.enum(['onboarding', 'active']),
    /** `[oeste, sul, leste, norte]` ou `null` quando a prefeitura não tem limite. */
    bounds: z.tuple([z.number(), z.number(), z.number(), z.number()]).nullable(),
  }),
  user: z.object({ id: z.uuid(), name: z.string() }),
  role: z.enum(PANEL_ROLES),
  departments: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type PanelContext = z.infer<typeof panelContextSchema>;

/**
 * Onde o agente baixa o app (`GET /public/agent-app`): o mesmo link do convite por e-mail,
 * configurado em cada ambiente. `androidIsApk`: o link é um APK (instalação fora da loja).
 */
export const agentAppResponseSchema = z.object({
  androidUrl: z.string().nullable(),
  androidIsApk: z.boolean(),
});
export type AgentAppResponse = z.infer<typeof agentAppResponseSchema>;

/** Link de APK (instalação direta, fora da loja), e não de uma loja de aplicativos. */
export function isApkUrl(url: string): boolean {
  // Sem `URL`: o shared compila sem os tipos do navegador e do Node. Olha só o caminho.
  const path = url.split(/[?#]/, 1)[0] ?? '';
  return /^https?:\/\/[^/]+\/.*\.apk$/i.test(path);
}

export const panelCountsSchema = z.object({
  triage: z.number().int(),
  awaitingReview: z.number().int(),
  impeded: z.number().int(),
  stationQueue: z.number().int().default(0),
  /** Ocorrências pendentes da concessionária no alcance (#14). */
  utilityPending: z.number().int().default(0),
});
export type PanelCounts = z.infer<typeof panelCountsSchema>;

export const MAP_STATUS_FILTERS = [
  'open_and_in_progress',
  'open',
  'in_progress',
  'pending_utility',
] as const;
export const mapStatusFilterSchema = z.enum(MAP_STATUS_FILTERS);
export type MapStatusFilter = z.infer<typeof mapStatusFilterSchema>;

export const MAP_PERIODS = [7, 30, 90, null] as const;
export type MapPeriod = (typeof MAP_PERIODS)[number];

/** Na query string o período vem como texto: `'7' | '30' | '90' | 'all'`. */
export const mapDaysSchema = z.preprocess(
  (value) => {
    if (value === undefined) return 30;
    if (value === 'all') return null;
    if (typeof value === 'string' && /^\d+$/.test(value)) return Number(value);
    return value;
  },
  z.union([z.literal(7), z.literal(30), z.literal(90), z.null()]),
);

/** Valor do filtro de bairro para as ocorrências sem bairro (`neighborhood IS NULL`). */
export const NO_NEIGHBORHOOD = '__none__';

export const neighborhoodFilterSchema = z.string().min(1).max(120).optional();

/** Bairros efetivos da prefeitura (camada própria ou malha do IBGE), em ordem pt-BR. */
export const neighborhoodsResponseSchema = z.object({
  items: z.array(z.string()),
  source: z.enum(['ibge', 'tenant']).nullable(),
  /** Ocorrências na triagem, em atendimento ou pendentes por bairro, no alcance de quem pede. */
  openCounts: z.record(z.string(), z.number().int().nonnegative()).default({}),
});
export type NeighborhoodsResponse = z.infer<typeof neighborhoodsResponseSchema>;

export const occurrenceMapQuerySchema = z.object({
  status: mapStatusFilterSchema.default('open_and_in_progress'),
  categoryId: z.uuid().optional(),
  neighborhood: neighborhoodFilterSchema,
  days: mapDaysSchema,
  /** Com prazo, o mapa mostra só ocorrências em atendimento. */
  deadline: z.enum(DEADLINE_FILTERS).optional(),
});
export type OccurrenceMapQuery = z.infer<typeof occurrenceMapQuerySchema>;

export const occurrenceSummaryQuerySchema = occurrenceMapQuerySchema.pick({
  categoryId: true,
  neighborhood: true,
  days: true,
});
export type OccurrenceSummaryQuery = z.infer<typeof occurrenceSummaryQuerySchema>;

export const occurrenceSummarySchema = z.object({
  triage: z.number().int(),
  inProgress: z.number().int(),
  pendingUtility: z.number().int().default(0),
  dueSoon: z.number().int(),
  overdue: z.number().int(),
});
export type OccurrenceSummary = z.infer<typeof occurrenceSummarySchema>;

export const occurrencePointSchema = z.object({
  id: z.uuid(),
  location: geoPointSchema,
  categoryId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  status: occurrenceStatusSchema,
  requestCount: z.number().int(),
  /** Algum relato não cancelado indicou risco nas perguntas da abertura (#11). */
  hasRisk: z.boolean().default(false),
  /** Endereço do primeiro relato: nomeia a ocorrência na lista do mapa ("Ver em lista"). */
  address: z.string().nullable().default(null),
  statusSince: z.iso.datetime(),
  deadlineStatus: z.enum(DEADLINE_STATUSES),
  dueAt: z.iso.datetime().nullable(),
});
export type OccurrencePoint = z.infer<typeof occurrencePointSchema>;

export const occurrenceMapResponseSchema = z.object({
  total: z.number().int(),
  items: z.array(occurrencePointSchema),
});
export type OccurrenceMapResponse = z.infer<typeof occurrenceMapResponseSchema>;

export const panelSearchResultSchema = z.object({
  occurrenceId: z.uuid(),
  protocol: z.string(),
  categoryName: z.string(),
  address: z.string().nullable(),
  location: geoPointSchema,
  status: occurrenceStatusSchema,
  /** O protocolo achado é de um relato cancelado (a busca por protocolo acha esses também). */
  requestCancelled: z.boolean().optional(),
});
export type PanelSearchResult = z.infer<typeof panelSearchResultSchema>;

export const panelSearchResponseSchema = z.object({ items: z.array(panelSearchResultSchema) });
export type PanelSearchResponse = z.infer<typeof panelSearchResponseSchema>;

/**
 * Registro de campo que chegou depois de a atividade mudar (#22): cancelada, reatribuída ou em
 * status que não aceitava a ação. Não mudou o status; o gestor vê e dispensa.
 */
export const fieldReportViewSchema = z.object({
  id: z.uuid(),
  workOrderId: z.uuid(),
  action: agentFieldActionSchema,
  note: z.string().nullable(),
  impedimentReason: impedimentReasonSchema.nullable(),
  /** Hora do campo (corrigida pela diferença de relógio do aparelho). */
  occurredAt: z.iso.datetime(),
  receivedAt: z.iso.datetime(),
  /**
   * A hora do aparelho não servia (no futuro, antes da criação da atividade, ou inválida): vale a
   * chegada. A tela avisa, como no selo "Registrado sem internet".
   */
  fieldTimeAdjusted: z.boolean().default(false),
  agentName: z.string(),
  teamName: z.string(),
  /** Status da atividade quando o registro chegou. */
  workOrderStatus: workOrderStatusSchema,
  /** Fotos do registro (conclusão ou impedimento), com link assinado de 15 min. */
  photos: z.array(z.object({ id: z.uuid(), url: z.string(), takenAt: z.iso.datetime() })),
});
export type FieldReportView = z.infer<typeof fieldReportViewSchema>;

/** Resposta de dispensar um registro de campo; repetir devolve a mesma dispensa. */
export const fieldReportDismissResultSchema = z.object({
  id: z.uuid(),
  dismissedAt: z.iso.datetime(),
});
export type FieldReportDismissResult = z.infer<typeof fieldReportDismissResultSchema>;

export const occurrenceDetailSchema = z.object({
  id: z.uuid(),
  status: occurrenceStatusSchema,
  statusSince: z.iso.datetime(),
  category: z.object({
    id: z.uuid(),
    name: z.string(),
    icon: z.string().nullable(),
    iconGroup: iconGroupSchema,
    clusterRadiusM: z.number(),
    defaultDeadlineDays: z.number().int(),
    departmentId: z.uuid(),
    departmentName: z.string(),
  }),
  address: z.string().nullable(),
  location: geoPointSchema,
  requestCount: z.number().int(),
  requests: z.array(
    z.object({
      id: z.uuid(),
      protocol: z.string(),
      description: z.string().nullable(),
      createdAt: z.iso.datetime(),
      distanceM: z.number(),
      photoUrl: z.string().nullable(),
      /** Problema escolhido na abertura; nulo nas solicitações de antes do catálogo de atividades. */
      problem: requestProblemViewSchema.nullable().default(null),
      /** Respostas da abertura (perguntas antigas e formulário) como eram na época. */
      answers: z.array(requestAnswerViewSchema).default([]),
      /** O cidadão pediu anonimato: a tela mostra "Cidadão anônimo" (RF-32). */
      anonymous: z.boolean().default(false),
      /** O relato indicou risco: pelo problema, por uma opção ou por "Sim" numa pergunta (RF-26). */
      hasRisk: z.boolean().default(false),
    }),
  ),
  /** Relatos cancelados pelo cidadão: fora da contagem e das ações, só para mostrar. */
  cancelledRequests: z
    .array(
      z.object({
        protocol: z.string(),
        description: z.string().nullable(),
        createdAt: z.iso.datetime(),
        cancelledAt: z.iso.datetime(),
      }),
    )
    .default([]),
  suggestions: z.array(
    z.object({
      occurrenceId: z.uuid(),
      protocol: z.string(),
      categoryName: z.string(),
      description: z.string().nullable(),
      distanceM: z.number(),
      requestCount: z.number().int(),
      /** A sugerida já tem atividade. */
      hasActiveWorkOrder: z.boolean(),
      /**
       * Ao juntar, é a sugerida que fica (tem atividade ou está pendente da concessionária): os
       * relatos desta vão para lá. A mesma regra da junção.
       */
      suggestedStays: z.boolean().default(false),
    }),
  ),
  activeWorkOrder: z
    .object({
      id: z.uuid(),
      status: workOrderStatusSchema,
      teamId: z.uuid(),
      teamName: z.string(),
      /** Prazo interno da atividade (fim do dia escolhido); `null` sem prazo. */
      dueAt: z.iso.datetime().nullable(),
      /** Desde quando a atividade está no status atual (a espera do impedimento). */
      statusSince: z.iso.datetime(),
      /** Motivo do agente, só quando impedida (`null` sem motivo conhecido). */
      impedimentReason: impedimentReasonSchema.nullable(),
      /** Orientações do gestor para a equipe, dadas ao atribuir ou reatribuir. */
      managerInstructions: z.string().nullable(),
      /**
       * Roteiro de que a atividade é parada (#13), com o número como no detalhe do roteiro;
       * `null` quando avulsa (ou tirada do roteiro).
       */
      route: z
        .object({
          id: z.uuid(),
          name: z.string(),
          dueAt: z.iso.datetime(),
          stopNumber: z.number().int(),
          stopCount: z.number().int(),
        })
        .nullable()
        .optional(),
      /** Selo "Registrado sem internet" da ação que levou ao status atual (#22). */
      offline: workOrderOfflineSchema.nullable().optional(),
      /**
       * O que levou a atividade à situação atual, só em "Ajuste pedido" (a mensagem e os motivos
       * do gestor) e "Impedida" (a nota do agente): quem escreveu, quando e o texto.
       */
      statusNote: z
        .object({
          text: z.string().nullable(),
          reasons: z.array(reworkReasonSchema),
          authorName: z.string().nullable(),
          at: z.iso.datetime(),
        })
        .nullable(),
    })
    .nullable(),
  /** Registros de campo não dispensados, do mais recente para o mais antigo (#22). */
  fieldReports: z.array(fieldReportViewSchema).default([]),
  /**
   * O que quem relatou recebeu na conclusão: o texto e as fotos publicadas na Revisão. Nulo antes
   * de publicar (e fora de concluída/aguardando confirmação). Para responder a uma contestação.
   */
  publication: z
    .object({
      publicNote: z.string().nullable(),
      publishedAt: z.iso.datetime(),
      teamName: z.string().nullable(),
      photoUrls: z.array(z.string()),
    })
    .nullable()
    .default(null),
});
export type OccurrenceDetail = z.infer<typeof occurrenceDetailSchema>;

export const teamOptionSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  activeAgentCount: z.number().int(),
  openWorkOrderCount: z.number().int(),
  baseDistanceM: z.number().nullable(),
});
export type TeamOption = z.infer<typeof teamOptionSchema>;

export const teamOptionsResponseSchema = z.object({
  suggestedTeamId: z.uuid().nullable(),
  defaultDueDate: z.iso.date(),
  departmentName: z.string(),
  items: z.array(teamOptionSchema),
});
export type TeamOptionsResponse = z.infer<typeof teamOptionsResponseSchema>;

export const assignBodySchema = z.object({
  teamId: z.uuid(),
  dueDate: z.iso.date(),
  instructions: z
    .string()
    .trim()
    .max(MANAGER_INSTRUCTIONS_MAX)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value)),
});
export type AssignBody = z.infer<typeof assignBodySchema>;

export const rejectBodySchema = z.object({
  reason: z.string().trim().min(REJECT_REASON_MIN).max(REJECT_REASON_MAX),
});
export type RejectBody = z.infer<typeof rejectBodySchema>;

export const mergeBodySchema = z.object({ otherOccurrenceId: z.uuid() });
export type MergeBody = z.infer<typeof mergeBodySchema>;
export const dismissSuggestionBodySchema = mergeBodySchema;
export type DismissSuggestionBody = MergeBody;

export const splitBodySchema = z.object({ requestIds: z.array(z.uuid()).min(1) });
export type SplitBody = z.infer<typeof splitBodySchema>;

export const assignResponseSchema = z.object({ occurrenceId: z.uuid(), workOrderId: z.uuid() });
export type AssignResponse = z.infer<typeof assignResponseSchema>;
export const mergeResponseSchema = z.object({ survivorId: z.uuid() });
export type MergeResponse = z.infer<typeof mergeResponseSchema>;
export const splitResponseSchema = z.object({ newOccurrenceId: z.uuid() });
export type SplitResponse = z.infer<typeof splitResponseSchema>;

export const triageRowSchema = z.object({
  occurrenceId: z.uuid(),
  protocol: z.string(),
  categoryId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  address: z.string().nullable(),
  /** Onde fica a ocorrência: o mapa da Triagem e a ordem do roteiro (#13). */
  location: geoPointSchema,
  /** Posto da categoria: atribuir em lote só junta ocorrências do mesmo posto (mesmas equipes). */
  departmentId: z.uuid(),
  departmentName: z.string(),
  /** Abertura: o relato não cancelado mais antigo da ocorrência (#49). */
  openedAt: z.iso.datetime(),
  requestCount: z.number().int(),
  /** Algum relato não cancelado indicou risco nas perguntas da abertura (#11). */
  hasRisk: z.boolean().default(false),
  suggestionCount: z.number().int(),
  statusSince: z.iso.datetime(),
  /** Prazo da etapa atual (o relógio único do painel); null quando a etapa não tem prazo. */
  dueAt: z.iso.datetime().nullable(),
  /** Contestada pelo cidadão e ainda sem novo atendimento (J01): a hora da contestação. */
  contestedAt: z.iso.datetime().nullable().default(null),
});
export type TriageRow = z.infer<typeof triageRowSchema>;

/** Na query string o booleano vem como texto: `'true' | 'false'`. */
const queryBooleanSchema = z.preprocess(
  (value) => (value === 'true' ? true : value === 'false' ? false : value),
  z.boolean(),
);

export const triageQuerySchema = z.object({
  categoryId: z.uuid().optional(),
  onlySuggestions: queryBooleanSchema.default(false),
  ...queueSortFields(TRIAGE_SORTS),
});
export type TriageQuery = z.infer<typeof triageQuerySchema>;

export const triageResponseSchema = z.object({
  total: z.number().int(),
  items: z.array(triageRowSchema),
});
export type TriageResponse = z.infer<typeof triageResponseSchema>;

/** Tamanho e cor do pino do mapa pela soma de relatos. */
export function pinStyleFor(reportCount: number): {
  size: number;
  tone: 'primary' | 'warning' | 'danger';
} {
  if (reportCount <= 1) return { size: 32, tone: 'primary' };
  if (reportCount === 2) return { size: 36, tone: 'primary' };
  if (reportCount === 3) return { size: 40, tone: 'primary' };
  if (reportCount === 4) return { size: 42, tone: 'primary' };
  if (reportCount <= 7) return { size: 48, tone: 'warning' };
  if (reportCount <= 10) return { size: 50, tone: 'warning' };
  if (reportCount <= 15) return { size: 54, tone: 'warning' };
  return { size: 64, tone: 'danger' };
}

/** A triagem está atrasada quando o status dura `TRIAGE_LATE_HOURS` ou mais. */
export function isTriageLate(statusSince: Date, now: Date): boolean {
  return now.getTime() - statusSince.getTime() >= TRIAGE_LATE_HOURS * 3_600_000;
}
