import { z } from 'zod';
import { ICON_GROUPS } from './enums.js';
import { STATION_QUEUE_SORTS, queueSortFields } from './queue-sort.js';
import type { OccurrenceStatus } from './occurrence-status.js';
import {
  FINAL_REQUEST_STATUSES,
  REQUEST_STATUSES,
  requestStatusSchema,
  type RequestStatus,
} from './request-status.js';
import { workOrderStatusSchema } from './work-order-status.js';

// ── Enums e constantes de Postos e Workflows ──────────────────────────────

export const DEPARTMENT_KINDS = ['central', 'regular'] as const;
export const departmentKindSchema = z.enum(DEPARTMENT_KINDS);
export type DepartmentKind = z.infer<typeof departmentKindSchema>;

export const WORKFLOW_VERSION_STATUSES = ['draft', 'published', 'archived'] as const;
export const workflowVersionStatusSchema = z.enum(WORKFLOW_VERSION_STATUSES);
export type WorkflowVersionStatus = z.infer<typeof workflowVersionStatusSchema>;

export const WORKFLOW_VERSION_STATUS_LABELS: Record<WorkflowVersionStatus, string> = {
  draft: 'Rascunho',
  published: 'Publicada',
  archived: 'Arquivada',
};

export const WORKFLOW_STEP_TYPES = ['review', 'field', 'citizen', 'final'] as const;
export const workflowStepTypeSchema = z.enum(WORKFLOW_STEP_TYPES);
export type WorkflowStepType = z.infer<typeof workflowStepTypeSchema>;

export const WORKFLOW_STEP_TYPE_LABELS: Record<WorkflowStepType, string> = {
  review: 'Análise',
  field: 'Campo',
  citizen: 'Cidadão',
  final: 'Final',
};

export const WORKFLOW_TRANSITION_TRIGGERS = [
  'manual',
  'field_complete',
  'field_impediment',
  'citizen_confirm',
  'citizen_contest',
  'auto_timeout',
] as const;
export const workflowTransitionTriggerSchema = z.enum(WORKFLOW_TRANSITION_TRIGGERS);
export type WorkflowTransitionTrigger = z.infer<typeof workflowTransitionTriggerSchema>;

export const WORKFLOW_TRANSITION_TRIGGER_LABELS: Record<WorkflowTransitionTrigger, string> = {
  manual: 'Manual (gestor)',
  field_complete: 'Automática: campo concluiu',
  field_impediment: 'Automática: impedimento em campo',
  citizen_confirm: 'Automática: cidadão confirmou',
  citizen_contest: 'Automática: cidadão contestou',
  auto_timeout: 'Automática: prazo expirado',
};

export const WORKFLOW_TRANSITION_ACTORS = [
  'manager',
  'tenant_admin',
  'field_agent',
  'citizen',
  'system',
] as const;
export const workflowTransitionActorSchema = z.enum(WORKFLOW_TRANSITION_ACTORS);
export type WorkflowTransitionActor = z.infer<typeof workflowTransitionActorSchema>;

export const WORKFLOW_TRANSITION_ACTOR_LABELS: Record<WorkflowTransitionActor, string> = {
  manager: 'Gestor da secretaria',
  tenant_admin: 'Admin da prefeitura',
  field_agent: 'Agente de campo',
  citizen: 'Cidadão',
  system: 'Sistema',
};

export const WORKFLOW_EVENT_KINDS = [
  'enter',
  'transition',
  'reclassify',
  'version_migrate',
  /** A parada saiu do roteiro (#13): sem troca de etapa, só o registro no histórico. */
  'route_removed',
] as const;
export const workflowEventKindSchema = z.enum(WORKFLOW_EVENT_KINDS);
export type WorkflowEventKind = z.infer<typeof workflowEventKindSchema>;

export const PUBLIC_STATUS_TO_OCCURRENCE_STATUS: Record<RequestStatus, OccurrenceStatus> = {
  open: 'triage',
  in_progress: 'in_progress',
  pending_utility: 'pending_utility',
  awaiting_confirmation: 'awaiting_confirmation',
  completed: 'completed',
  rejected: 'rejected',
  cancelled: 'cancelled',
};

export const WORKFLOW_KEY_MIN_LENGTH = 2;
export const WORKFLOW_KEY_MAX_LENGTH = 50;
export const WORKFLOW_KEY_REGEX = new RegExp(
  `^[a-z][a-z0-9_]{${WORKFLOW_KEY_MIN_LENGTH - 1},${WORKFLOW_KEY_MAX_LENGTH - 1}}$`,
);

/** Limites dos textos e prazos de etapa e transição (o editor monta as mensagens com eles). */
export const WORKFLOW_TEXT_MIN = 2;
export const WORKFLOW_ITEM_TEXT_MAX = 80;
export const WORKFLOW_STATION_ROLE_MAX = 60;
export const WORKFLOW_DAYS_MIN = 1;
export const WORKFLOW_DAYS_MAX = 365;

/**
 * Chaves de transição que os botões próprios do painel procuram para mover o workflow junto
 * (`syncWorkflowTransition`). Uma transição só fica ligada a esse botão se tiver a chave exata.
 */
export const PANEL_TRANSITION_KEYS = [
  'atribuir',
  'recusar',
  'publicar',
  'pedir_ajuste',
  'reagendar',
  'reatribuir',
] as const;
export type PanelTransitionKey = (typeof PANEL_TRANSITION_KEYS)[number];

export const PANEL_TRANSITION_LABELS: Record<PanelTransitionKey, string> = {
  atribuir: 'Atribuir equipe',
  recusar: 'Recusar ocorrência',
  publicar: 'Publicar para o cidadão',
  pedir_ajuste: 'Pedir ajuste à equipe',
  reagendar: 'Mudar prazo',
  reatribuir: 'Reatribuir equipe',
};

export function isPanelTransitionKey(key: string): key is PanelTransitionKey {
  return (PANEL_TRANSITION_KEYS as readonly string[]).includes(key);
}

/**
 * A transição pode exigir foto? As manuais com chave de botão próprio do painel (atribuir,
 * recusar, publicar…) abrem telas que não pedem foto: a exigência seria ignorada (#11, BUG-02).
 */
export function transitionAllowsPhoto(transition: { key: string; trigger: string }): boolean {
  return !(transition.trigger === 'manual' && isPanelTransitionKey(transition.key));
}

export const WORKFLOW_NAME_MAX = 80;
export const WORKFLOW_DESCRIPTION_MAX = 500;
export const STATION_DESCRIPTION_MAX = 300;
export const STATION_QUEUE_LIMIT = 200;
export const TRANSITION_COMMENT_MAX = 1000;
export const TRANSITION_REASON_MIN = 3;
export const TRANSITION_REASON_MAX = 500;

const COMBINING_MARKS = /[\u0300-\u036f]/g;
const NON_KEY_CHARACTERS = /[^a-z0-9]+/g;
const EDGE_UNDERSCORES = /^_+|_+$/g;

export interface BuildWorkflowKeyInput {
  /** Nome da etapa ou rótulo da transição. */
  source: string;
  /** Chaves já usadas no escopo (etapas da versão ou transições da mesma etapa de origem). */
  takenKeys: Iterable<string>;
  /** Base da chave quando o nome não gera uma válida (ex.: só símbolos ou começa por número). */
  fallbackPrefix: 'etapa' | 'acao';
}

function slugifyWorkflowKey(source: string): string | null {
  const slug = source
    .normalize('NFKD')
    .replace(COMBINING_MARKS, '')
    .toLowerCase()
    .replace(NON_KEY_CHARACTERS, '_')
    .slice(0, WORKFLOW_KEY_MAX_LENGTH)
    .replace(EDGE_UNDERSCORES, '');
  return WORKFLOW_KEY_REGEX.test(slug) ? slug : null;
}

function firstFreeNumberedKey(prefix: string, taken: ReadonlySet<string>): string {
  let number = 1;
  while (taken.has(`${prefix}_${number}`)) number += 1;
  return `${prefix}_${number}`;
}

function firstFreeSuffixedKey(base: string, taken: ReadonlySet<string>): string {
  if (!taken.has(base)) return base;
  let number = 2;
  for (;;) {
    const suffix = `_${number}`;
    const stem = base
      .slice(0, WORKFLOW_KEY_MAX_LENGTH - suffix.length)
      .replace(EDGE_UNDERSCORES, '');
    const candidate = `${stem}${suffix}`;
    if (!taken.has(candidate)) return candidate;
    number += 1;
  }
}

/**
 * Chave interna gerada a partir do nome: minúsculas, sem acento, "_" no lugar de espaços e símbolos,
 * dentro de `WORKFLOW_KEY_REGEX` e fora de `takenKeys` (sufixo `_2`, `_3`… quando já existe).
 */
export function buildWorkflowKey(input: BuildWorkflowKeyInput): string {
  const taken = new Set(input.takenKeys);
  const base = slugifyWorkflowKey(input.source);
  if (base === null) return firstFreeNumberedKey(input.fallbackPrefix, taken);
  return firstFreeSuffixedKey(base, taken);
}

const workflowKeySchema = z
  .string()
  .trim()
  .regex(WORKFLOW_KEY_REGEX, 'Use letras minúsculas, números e "_" (2 a 50 caracteres).');

const trimmedText = (min: number, max: number) => z.string().trim().min(min).max(max);

const workflowDaysSchema = z
  .number()
  .int()
  .min(WORKFLOW_DAYS_MIN)
  .max(WORKFLOW_DAYS_MAX)
  .nullable()
  .default(null);

const optionalNullableText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) => (value === undefined || value === null || value === '' ? null : value));

const optionalPatchText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .optional()
    .transform((value) =>
      value === undefined ? undefined : value === null || value === '' ? null : value,
    );

// ── Exigências e definições de etapa / transição ──────────────────────────

export const transitionRequirementsSchema = z.object({
  comment: z.boolean().default(false),
  reason: z.boolean().default(false),
  photo: z.boolean().default(false),
  team: z.boolean().default(false),
  dueDate: z.boolean().default(false),
});
export type TransitionRequirements = z.infer<typeof transitionRequirementsSchema>;

export const EMPTY_TRANSITION_REQUIREMENTS: TransitionRequirements = {
  comment: false,
  reason: false,
  photo: false,
  team: false,
  dueDate: false,
};

export const stepPositionSchema = z
  .object({
    x: z.number(),
    y: z.number(),
  })
  .nullable()
  .default(null);
export type StepPosition = z.infer<typeof stepPositionSchema>;

export const workflowStepInputSchema = z.object({
  key: workflowKeySchema,
  name: trimmedText(WORKFLOW_TEXT_MIN, WORKFLOW_ITEM_TEXT_MAX),
  stepType: workflowStepTypeSchema,
  departmentId: z.uuid().nullable().default(null),
  useCategoryDepartment: z.boolean().default(false),
  publicStatus: requestStatusSchema,
  slaDays: workflowDaysSchema,
  isInitial: z.boolean().default(false),
  visibleToCitizen: z.boolean().default(false),
  position: stepPositionSchema,
  sortOrder: z.number().int().min(0).default(0),
});
export type WorkflowStepInput = z.infer<typeof workflowStepInputSchema>;

export const workflowTransitionInputSchema = z.object({
  key: workflowKeySchema,
  label: trimmedText(WORKFLOW_TEXT_MIN, WORKFLOW_ITEM_TEXT_MAX),
  fromStepKey: workflowKeySchema,
  toStepKey: workflowKeySchema,
  trigger: workflowTransitionTriggerSchema.default('manual'),
  allowedActors: z.array(workflowTransitionActorSchema).min(1),
  requirements: transitionRequirementsSchema.default(EMPTY_TRANSITION_REQUIREMENTS),
  visibleToCitizen: z.boolean().default(false),
  autoAfterDays: workflowDaysSchema,
  sortOrder: z.number().int().min(0).default(0),
});
export type WorkflowTransitionInput = z.infer<typeof workflowTransitionInputSchema>;

export const workflowDefinitionInputSchema = z.object({
  steps: z.array(workflowStepInputSchema).min(1),
  transitions: z.array(workflowTransitionInputSchema),
});
export type WorkflowDefinitionInput = z.infer<typeof workflowDefinitionInputSchema>;

// ── Definição de template (postos por papel) ──────────────────────────────

export const workflowTemplateStepSchema = z.object({
  key: workflowKeySchema,
  name: trimmedText(WORKFLOW_TEXT_MIN, WORKFLOW_ITEM_TEXT_MAX),
  stepType: workflowStepTypeSchema,
  stationRole: z
    .string()
    .trim()
    .min(WORKFLOW_TEXT_MIN)
    .max(WORKFLOW_STATION_ROLE_MAX)
    .nullable()
    .default(null),
  publicStatus: requestStatusSchema,
  slaDays: workflowDaysSchema,
  isInitial: z.boolean().default(false),
  visibleToCitizen: z.boolean().default(false),
  position: stepPositionSchema,
  sortOrder: z.number().int().min(0).default(0),
});
export type WorkflowTemplateStep = z.infer<typeof workflowTemplateStepSchema>;

export const workflowTemplateDefinitionSchema = z.object({
  steps: z.array(workflowTemplateStepSchema).min(1),
  transitions: z.array(workflowTransitionInputSchema),
});
export type WorkflowTemplateDefinition = z.infer<typeof workflowTemplateDefinitionSchema>;

// ── Validador puro de workflows e templates ───────────────────────────────

export const WORKFLOW_VALIDATION_CODES = [
  'duplicate_step_key',
  'duplicate_transition_key',
  'unknown_step_ref',
  'initial_step_count',
  'initial_step_invalid_type',
  'final_step_has_outgoing',
  'final_step_invalid_public_status',
  'non_final_step_final_status',
  'non_final_step_no_outgoing',
  'unreachable_step',
  'no_reachable_completed_step',
  'department_required',
  'department_not_allowed',
  'department_not_found',
  'department_inactive',
  'field_station_without_team',
  'station_role_required',
  'station_role_not_allowed',
  'citizen_missing_triggers',
  'field_missing_complete_trigger',
  'invalid_public_status',
  'auto_timeout_requires_days',
  'auto_days_requires_trigger',
  'auto_timeout_requires_system_actor',
  'panel_action_photo',
] as const;
export type WorkflowValidationCode = (typeof WORKFLOW_VALIDATION_CODES)[number];

export const workflowValidationIssueSchema = z.object({
  code: z.enum(WORKFLOW_VALIDATION_CODES),
  message: z.string(),
  stepKey: z.string().optional(),
  transitionKey: z.string().optional(),
  /** Posição (a partir de 0) da etapa ou transição com problema, na ordem enviada. */
  stepIndex: z.number().int().optional(),
  transitionIndex: z.number().int().optional(),
  /** Chave repetida: posição do primeiro item que já usava a chave. */
  firstIndex: z.number().int().optional(),
  /** Referência inexistente: se é a etapa de origem ou a de destino. */
  missingRef: z.enum(['origin', 'destination']).optional(),
});
export type WorkflowValidationIssue = z.infer<typeof workflowValidationIssueSchema>;

export const workflowValidationResultSchema = z.object({
  valid: z.boolean(),
  issues: z.array(workflowValidationIssueSchema),
});
export type WorkflowValidationResult = z.infer<typeof workflowValidationResultSchema>;

export interface StationValidationInfo {
  id: string;
  active: boolean;
  teamCount: number;
}

export interface WorkflowValidationContext {
  departments: readonly StationValidationInfo[];
  isDefaultWorkflow?: boolean;
}

interface BaseStepForValidation {
  key: string;
  stepType: WorkflowStepType;
  publicStatus: RequestStatus;
  isInitial: boolean;
}

interface StructureStep {
  key: string;
}

interface StructureTransition {
  key: string;
  fromStepKey: string;
  toStepKey: string;
}

/**
 * Problemas que impedem até gravar o rascunho: chaves repetidas e transições apontando para etapa
 * inexistente. As demais regras só bloqueiam a publicação.
 */
export function findGraphStructureIssues(
  steps: readonly StructureStep[],
  transitions: readonly StructureTransition[],
): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = [];
  const firstStepByKey = new Map<string, number>();
  steps.forEach((step, stepIndex) => {
    const firstIndex = firstStepByKey.get(step.key);
    if (firstIndex === undefined) {
      firstStepByKey.set(step.key, stepIndex);
      return;
    }
    issues.push({
      code: 'duplicate_step_key',
      stepKey: step.key,
      stepIndex,
      firstIndex,
      message: `Chave de etapa repetida: "${step.key}".`,
    });
  });
  const firstTransitionByPair = new Map<string, number>();
  transitions.forEach((transition, transitionIndex) => {
    const ref = { stepKey: transition.fromStepKey, transitionKey: transition.key, transitionIndex };
    const pairKey = `${transition.fromStepKey}:${transition.key}`;
    const firstIndex = firstTransitionByPair.get(pairKey);
    if (firstIndex === undefined) {
      firstTransitionByPair.set(pairKey, transitionIndex);
    } else {
      issues.push({
        code: 'duplicate_transition_key',
        ...ref,
        firstIndex,
        message: `Chave de transição repetida "${transition.key}" na etapa "${transition.fromStepKey}".`,
      });
    }
    if (!firstStepByKey.has(transition.fromStepKey)) {
      issues.push({
        code: 'unknown_step_ref',
        ...ref,
        missingRef: 'origin',
        message: `Transição "${transition.key}" aponta para etapa de origem inexistente "${transition.fromStepKey}".`,
      });
    }
    if (!firstStepByKey.has(transition.toStepKey)) {
      issues.push({
        code: 'unknown_step_ref',
        ...ref,
        missingRef: 'destination',
        message: `Transição "${transition.key}" aponta para etapa de destino inexistente "${transition.toStepKey}".`,
      });
    }
  });
  return issues;
}

function validateGraphCore(
  steps: readonly BaseStepForValidation[],
  transitions: readonly WorkflowTransitionInput[],
): WorkflowValidationIssue[] {
  const issues: WorkflowValidationIssue[] = findGraphStructureIssues(steps, transitions);
  const stepByKey = new Map<string, BaseStepForValidation>();

  for (const step of steps) {
    if (!stepByKey.has(step.key)) stepByKey.set(step.key, step);

    if (!REQUEST_STATUSES.includes(step.publicStatus)) {
      issues.push({
        code: 'invalid_public_status',
        stepKey: step.key,
        message: `Status público inválido na etapa "${step.key}".`,
      });
    } else if (step.stepType === 'final' && !FINAL_REQUEST_STATUSES.includes(step.publicStatus)) {
      issues.push({
        code: 'final_step_invalid_public_status',
        stepKey: step.key,
        message: `Etapa final "${step.key}" precisa usar um status final (concluída, recusada ou cancelada).`,
      });
    } else if (step.stepType !== 'final' && FINAL_REQUEST_STATUSES.includes(step.publicStatus)) {
      issues.push({
        code: 'non_final_step_final_status',
        stepKey: step.key,
        message: `Etapa não final "${step.key}" não pode usar um status final.`,
      });
    }
  }

  const initialSteps = steps.filter((s) => s.isInitial);
  if (initialSteps.length !== 1) {
    issues.push({
      code: 'initial_step_count',
      message:
        initialSteps.length === 0
          ? 'O workflow precisa ter exatamente uma etapa inicial.'
          : 'O workflow não pode ter mais de uma etapa inicial.',
    });
  } else {
    const initial = initialSteps[0]!;
    if (initial.stepType === 'final' || initial.stepType === 'citizen') {
      issues.push({
        code: 'initial_step_invalid_type',
        stepKey: initial.key,
        message: 'A etapa inicial deve ser do tipo análise ou campo.',
      });
    }
  }

  const outgoingByStep = new Map<string, WorkflowTransitionInput[]>();

  for (const transition of transitions) {
    if (transition.requirements.photo && !transitionAllowsPhoto(transition)) {
      issues.push({
        code: 'panel_action_photo',
        stepKey: transition.fromStepKey,
        transitionKey: transition.key,
        message: `A transição "${transition.label}" usa o botão próprio do painel (${PANEL_TRANSITION_LABELS[transition.key as PanelTransitionKey]}), que não pede foto. Desmarque "Foto".`,
      });
    }
    if (transition.trigger === 'auto_timeout') {
      if (transition.autoAfterDays === null || transition.autoAfterDays < 1) {
        issues.push({
          code: 'auto_timeout_requires_days',
          stepKey: transition.fromStepKey,
          transitionKey: transition.key,
          message: `Transição automática "${transition.key}" precisa definir o prazo em dias.`,
        });
      }
      if (!transition.allowedActors.includes('system')) {
        issues.push({
          code: 'auto_timeout_requires_system_actor',
          stepKey: transition.fromStepKey,
          transitionKey: transition.key,
          message: `Transição automática "${transition.key}" precisa incluir o perfil "system".`,
        });
      }
    } else if (transition.autoAfterDays !== null) {
      issues.push({
        code: 'auto_days_requires_trigger',
        stepKey: transition.fromStepKey,
        transitionKey: transition.key,
        message: `Transição "${transition.key}" só pode ter prazo automático se o gatilho for "auto_timeout".`,
      });
    }

    const list = outgoingByStep.get(transition.fromStepKey) ?? [];
    list.push(transition);
    outgoingByStep.set(transition.fromStepKey, list);
  }

  for (const step of steps) {
    const outgoing = outgoingByStep.get(step.key) ?? [];
    if (step.stepType === 'final') {
      if (outgoing.length > 0) {
        issues.push({
          code: 'final_step_has_outgoing',
          stepKey: step.key,
          message: `Etapa final "${step.key}" não pode ter transições de saída.`,
        });
      }
      continue;
    }

    if (outgoing.length === 0) {
      issues.push({
        code: 'non_final_step_no_outgoing',
        stepKey: step.key,
        message: `Etapa "${step.key}" precisa ter ao menos uma transição de saída.`,
      });
    }

    if (step.stepType === 'citizen') {
      const triggers = new Set(outgoing.map((t) => t.trigger));
      const required: WorkflowTransitionTrigger[] = [
        'citizen_confirm',
        'citizen_contest',
        'auto_timeout',
      ];
      const missing = required.filter((trigger) => !triggers.has(trigger));
      if (missing.length > 0) {
        issues.push({
          code: 'citizen_missing_triggers',
          stepKey: step.key,
          message: `Etapa de cidadão "${step.key}" precisa ter as transições de confirmar, contestar e automática por prazo.`,
        });
      }
    }

    if (step.stepType === 'field') {
      const hasComplete = outgoing.some((t) => t.trigger === 'field_complete');
      if (!hasComplete) {
        issues.push({
          code: 'field_missing_complete_trigger',
          stepKey: step.key,
          message: `Etapa de campo "${step.key}" precisa ter uma transição para conclusão da atividade.`,
        });
      }
    }
  }

  // Alcance por BFS a partir da etapa inicial
  if (initialSteps.length === 1) {
    const startKey = initialSteps[0]!.key;
    const visited = new Set<string>([startKey]);
    const queue: string[] = [startKey];

    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const edge of outgoingByStep.get(current) ?? []) {
        if (stepByKey.has(edge.toStepKey) && !visited.has(edge.toStepKey)) {
          visited.add(edge.toStepKey);
          queue.push(edge.toStepKey);
        }
      }
    }

    for (const step of steps) {
      if (!visited.has(step.key)) {
        issues.push({
          code: 'unreachable_step',
          stepKey: step.key,
          message: `Etapa "${step.key}" é inalcançável a partir da etapa inicial.`,
        });
      }
    }

    const hasReachableCompleted = steps.some(
      (step) =>
        visited.has(step.key) && step.stepType === 'final' && step.publicStatus === 'completed',
    );
    if (!hasReachableCompleted) {
      issues.push({
        code: 'no_reachable_completed_step',
        message:
          'O workflow precisa ter ao menos uma etapa final com status público "Concluída" alcançável a partir da etapa inicial.',
      });
    }
  }

  return issues;
}

/** Valida um workflow concreto de prefeitura (regras 1 a 6 da spec). */
export function validateWorkflowDefinition(
  definition: WorkflowDefinitionInput,
  context: WorkflowValidationContext,
): WorkflowValidationResult {
  const issues = validateGraphCore(definition.steps, definition.transitions);
  const deptMap = new Map(context.departments.map((d) => [d.id, d]));

  for (const step of definition.steps) {
    const needsStation = step.stepType === 'review' || step.stepType === 'field';
    if (!needsStation) {
      if (step.departmentId !== null || step.useCategoryDepartment) {
        issues.push({
          code: 'department_not_allowed',
          stepKey: step.key,
          message: `Etapa "${step.key}" do tipo "${WORKFLOW_STEP_TYPE_LABELS[step.stepType]}" não pode apontar para uma secretaria.`,
        });
      }
      continue;
    }

    if (step.useCategoryDepartment) {
      if (!context.isDefaultWorkflow) {
        issues.push({
          code: 'department_required',
          stepKey: step.key,
          message: `Etapa "${step.key}" precisa apontar para uma secretaria específica da prefeitura.`,
        });
      }
      continue;
    }

    if (step.departmentId === null) {
      issues.push({
        code: 'department_required',
        stepKey: step.key,
        message: `Etapa "${step.key}" precisa apontar para uma secretaria ativa da prefeitura.`,
      });
      continue;
    }

    const station = deptMap.get(step.departmentId);
    if (!station) {
      issues.push({
        code: 'department_not_found',
        stepKey: step.key,
        message: `Secretaria configurada na etapa "${step.key}" não pertence a esta prefeitura.`,
      });
    } else if (!station.active) {
      issues.push({
        code: 'department_inactive',
        stepKey: step.key,
        message: `A secretaria da etapa "${step.key}" está desativada.`,
      });
    } else if (step.stepType === 'field' && station.teamCount < 1) {
      issues.push({
        code: 'field_station_without_team',
        stepKey: step.key,
        message: `Etapa de campo "${step.key}" exige que a secretaria tenha ao menos uma equipe ativa.`,
      });
    }
  }

  return { valid: issues.length === 0, issues };
}

/** Valida um workflow-modelo do catálogo global (postos referenciados por papel). */
export function validateWorkflowTemplateDefinition(
  definition: WorkflowTemplateDefinition,
): WorkflowValidationResult {
  const issues = validateGraphCore(definition.steps, definition.transitions);

  for (const step of definition.steps) {
    const needsStation = step.stepType === 'review' || step.stepType === 'field';
    if (needsStation && (!step.stationRole || step.stationRole.trim() === '')) {
      issues.push({
        code: 'station_role_required',
        stepKey: step.key,
        message: `Etapa "${step.key}" precisa definir o papel da secretaria (ex.: "Obras").`,
      });
    } else if (!needsStation && step.stationRole !== null) {
      issues.push({
        code: 'station_role_not_allowed',
        stepKey: step.key,
        message: `Etapa "${step.key}" do tipo "${WORKFLOW_STEP_TYPE_LABELS[step.stepType]}" não usa papel de secretaria.`,
      });
    }
  }

  return { valid: issues.length === 0, issues };
}

/** Extrai a lista ordenada e sem duplicatas de papéis de posto de um template. */
export function templateStationRoles(definition: WorkflowTemplateDefinition): string[] {
  const seen = new Set<string>();
  const roles: string[] = [];
  for (const step of definition.steps) {
    if (step.stationRole && !seen.has(step.stationRole)) {
      seen.add(step.stationRole);
      roles.push(step.stationRole);
    }
  }
  return roles;
}

// ── Definição canônica do Workflow Padrão ─────────────────────────────────

export const DEFAULT_WORKFLOW_NAME = 'Fluxo padrão';

/**
 * Chave da etapa "Pendente (concessionária)" do Fluxo padrão (#14). Só o modelo e a migração usam a
 * chave: o painel, os avisos e o lembrete reconhecem a pendência pelo status `pending_utility`.
 */
export const PENDING_UTILITY_STEP_KEY = 'pendente_concessionaria';

export const DEFAULT_WORKFLOW_DEFINITION: WorkflowDefinitionInput = {
  steps: [
    {
      key: 'triagem',
      name: 'Triagem',
      stepType: 'review',
      departmentId: null,
      useCategoryDepartment: true,
      publicStatus: 'open',
      slaDays: 2,
      isInitial: true,
      visibleToCitizen: false,
      position: { x: 0, y: 120 },
      sortOrder: 0,
    },
    {
      key: 'execucao',
      name: 'Execução',
      stepType: 'field',
      departmentId: null,
      useCategoryDepartment: true,
      publicStatus: 'in_progress',
      slaDays: 7,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 280, y: 120 },
      sortOrder: 1,
    },
    {
      key: 'impedimento',
      name: 'Impedimento',
      stepType: 'review',
      departmentId: null,
      useCategoryDepartment: true,
      publicStatus: 'in_progress',
      slaDays: 2,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 280, y: 300 },
      sortOrder: 2,
    },
    {
      key: 'revisao',
      name: 'Revisão',
      stepType: 'review',
      departmentId: null,
      useCategoryDepartment: true,
      publicStatus: 'in_progress',
      slaDays: 2,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 560, y: 120 },
      sortOrder: 3,
    },
    {
      key: 'confirmacao',
      name: 'Confirmação',
      stepType: 'citizen',
      departmentId: null,
      useCategoryDepartment: false,
      publicStatus: 'awaiting_confirmation',
      slaDays: 7,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 840, y: 120 },
      sortOrder: 4,
    },
    {
      key: 'concluida',
      name: 'Concluída',
      stepType: 'final',
      departmentId: null,
      useCategoryDepartment: false,
      publicStatus: 'completed',
      slaDays: null,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 1120, y: 60 },
      sortOrder: 5,
    },
    {
      key: 'recusada',
      name: 'Recusada',
      stepType: 'final',
      departmentId: null,
      useCategoryDepartment: false,
      publicStatus: 'rejected',
      slaDays: null,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 1120, y: 240 },
      sortOrder: 6,
    },
    {
      key: 'cancelada',
      name: 'Cancelada',
      stepType: 'final',
      departmentId: null,
      useCategoryDepartment: false,
      publicStatus: 'cancelled',
      slaDays: null,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 1120, y: 380 },
      sortOrder: 7,
    },
    {
      // #14: espera a concessionária (água, esgoto, energia); sem prazo (o lembrete é de 15 em 15 dias).
      key: PENDING_UTILITY_STEP_KEY,
      name: 'Pendente (concessionária)',
      stepType: 'review',
      departmentId: null,
      useCategoryDepartment: true,
      publicStatus: 'pending_utility',
      slaDays: null,
      isInitial: false,
      visibleToCitizen: false,
      position: { x: 560, y: 300 },
      sortOrder: 8,
    },
  ],
  transitions: [
    {
      key: 'atribuir',
      label: 'Atribuir a uma equipe',
      fromStepKey: 'triagem',
      toStepKey: 'execucao',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: false, photo: false, team: true, dueDate: true },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    },
    {
      key: 'recusar',
      label: 'Recusar',
      fromStepKey: 'triagem',
      toStepKey: 'recusada',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: true, photo: false, team: false, dueDate: false },
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 1,
    },
    {
      key: 'cancelar',
      label: 'Cancelar solicitação',
      fromStepKey: 'triagem',
      toStepKey: 'cancelada',
      trigger: 'manual',
      allowedActors: ['citizen'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 2,
    },
    {
      key: 'concluir',
      label: 'Concluir atividade',
      fromStepKey: 'execucao',
      toStepKey: 'revisao',
      trigger: 'field_complete',
      allowedActors: ['field_agent'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    },
    {
      key: 'impedimento',
      label: 'Registrar impedimento',
      fromStepKey: 'execucao',
      toStepKey: 'impedimento',
      trigger: 'field_impediment',
      allowedActors: ['field_agent'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 1,
    },
    {
      key: 'recusar',
      label: 'Recusar',
      fromStepKey: 'execucao',
      toStepKey: 'recusada',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: true, photo: false, team: false, dueDate: false },
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 2,
    },
    {
      key: 'reagendar',
      label: 'Reagendar',
      fromStepKey: 'impedimento',
      toStepKey: 'execucao',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: false, photo: false, team: false, dueDate: true },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    },
    {
      key: 'reatribuir',
      label: 'Reatribuir equipe',
      fromStepKey: 'impedimento',
      toStepKey: 'execucao',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: false, photo: false, team: true, dueDate: true },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 1,
    },
    {
      key: 'devolver_triagem',
      label: 'Devolver para triagem',
      fromStepKey: 'impedimento',
      toStepKey: 'triagem',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: true, reason: false, photo: false, team: false, dueDate: false },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 2,
    },
    {
      key: 'recusar',
      label: 'Recusar',
      fromStepKey: 'impedimento',
      toStepKey: 'recusada',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: true, photo: false, team: false, dueDate: false },
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 3,
    },
    {
      key: 'pedir_ajuste',
      label: 'Pedir ajuste',
      fromStepKey: 'revisao',
      toStepKey: 'execucao',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: true, reason: false, photo: false, team: false, dueDate: false },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    },
    {
      key: 'publicar',
      label: 'Publicar para o cidadão',
      fromStepKey: 'revisao',
      toStepKey: 'confirmacao',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 1,
    },
    {
      key: 'recusar',
      label: 'Recusar',
      fromStepKey: 'revisao',
      toStepKey: 'recusada',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: true, photo: false, team: false, dueDate: false },
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 2,
    },
    {
      key: 'confirmar',
      label: 'Confirmar conclusão',
      fromStepKey: 'confirmacao',
      toStepKey: 'concluida',
      trigger: 'citizen_confirm',
      allowedActors: ['citizen'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    },
    {
      key: 'contestar',
      label: 'Contestar atendimento',
      fromStepKey: 'confirmacao',
      toStepKey: 'triagem',
      trigger: 'citizen_contest',
      allowedActors: ['citizen'],
      requirements: { comment: true, reason: false, photo: false, team: false, dueDate: false },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 1,
    },
    {
      key: 'confirmacao_automatica',
      label: 'Confirmação automática (7 dias)',
      fromStepKey: 'confirmacao',
      toStepKey: 'concluida',
      trigger: 'auto_timeout',
      allowedActors: ['system'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: 7,
      sortOrder: 2,
    },
    {
      key: 'pendente_concessionaria',
      label: 'Pendente da concessionária',
      fromStepKey: 'triagem',
      toStepKey: PENDING_UTILITY_STEP_KEY,
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 3,
    },
    {
      key: 'pendente_concessionaria',
      label: 'Pendente da concessionária',
      fromStepKey: 'execucao',
      toStepKey: PENDING_UTILITY_STEP_KEY,
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 3,
    },
    {
      key: 'pendente_concessionaria',
      label: 'Pendente da concessionária',
      fromStepKey: 'impedimento',
      toStepKey: PENDING_UTILITY_STEP_KEY,
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 4,
    },
    {
      key: 'retomar_execucao',
      label: 'Retomar execução',
      fromStepKey: PENDING_UTILITY_STEP_KEY,
      toStepKey: 'execucao',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: false, photo: false, team: true, dueDate: true },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    },
    {
      key: 'devolver_triagem',
      label: 'Devolver para triagem',
      fromStepKey: PENDING_UTILITY_STEP_KEY,
      toStepKey: 'triagem',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 1,
    },
    {
      key: 'recusar',
      label: 'Recusar',
      fromStepKey: PENDING_UTILITY_STEP_KEY,
      toStepKey: 'recusada',
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { comment: false, reason: true, photo: false, team: false, dueDate: false },
      visibleToCitizen: true,
      autoAfterDays: null,
      sortOrder: 2,
    },
  ],
};

// ── Modelo de catálogo "Buraco na via" (#11) ──────────────────────────────

/** Nome do modelo gravado no catálogo pela migração 0061. */
export const BURACO_TEMPLATE_NAME = 'Buraco na via';

/** Papel de secretaria de cada etapa do modelo: a análise fica na central, o serviço em Obras. */
const BURACO_STATION_ROLES: Record<string, string | null> = {
  triagem: 'Central',
  revisao: 'Central',
  execucao: 'Obras',
  impedimento: 'Obras',
  // #14: a espera pela concessionária fica com Obras, como o impedimento que a origina.
  [PENDING_UTILITY_STEP_KEY]: 'Obras',
};

/**
 * Definição do modelo "Buraco na via": as etapas e transições do Fluxo padrão, com a análise na
 * central, o serviço em Obras e a conclusão em campo exigindo foto do serviço. A migração 0061
 * gravou a versão 1 (sem a pendência da concessionária); a 0064 publica a versão 2, com ela (#14).
 * O teste do banco compara a última versão com este conteúdo.
 */
export const BURACO_TEMPLATE_DEFINITION: WorkflowTemplateDefinition = {
  steps: DEFAULT_WORKFLOW_DEFINITION.steps.map((step) => ({
    key: step.key,
    name: step.name,
    stepType: step.stepType,
    stationRole: BURACO_STATION_ROLES[step.key] ?? null,
    publicStatus: step.publicStatus,
    slaDays: step.slaDays,
    isInitial: step.isInitial,
    visibleToCitizen: step.visibleToCitizen,
    position: step.position,
    sortOrder: step.sortOrder,
  })),
  transitions: DEFAULT_WORKFLOW_DEFINITION.transitions.map((transition) =>
    transition.trigger === 'field_complete'
      ? { ...transition, requirements: { ...transition.requirements, photo: true } }
      : transition,
  ),
};

// ── Schemas de API: Secretarias e catálogo de secretarias (Backoffice) ──

export const DEPARTMENT_CATALOG_ORIGINS = ['base', 'migration', 'created'] as const;
export type DepartmentCatalogOrigin = (typeof DEPARTMENT_CATALOG_ORIGINS)[number];

/** Nome padrão da secretaria central (fora do catálogo: não pode virar entrada). */
export const CENTRAL_DEPARTMENT_NAME = 'Prefeitura';

// Mesma tabela do `translate` de `department_name_key` (migração 0058): só os acentos do português.
const ACCENTED = 'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇáàâãäéèêëíìîïóòôõöúùûüç';
const PLAIN = 'AAAAAEEEEIIIIOOOOOUUUUCaaaaaeeeeiiiiooooouuuuc';
const UNACCENT = new Map([...ACCENTED].map((char, index) => [char, PLAIN[index]!]));

/**
 * Chave de comparação de nomes de secretaria, a mesma do banco (`department_name_key`): espaços
 * ASCII colapsados e aparados, sem os acentos do português, minúsculas.
 */
export function departmentNameKey(name: string): string {
  return [...name.replace(/[ \t\n\r\f\v]+/g, ' ').replace(/^ +| +$/g, '')]
    .map((char) => UNACCENT.get(char) ?? char)
    .join('')
    .toLowerCase();
}

/** Nome de secretaria do catálogo: 2 a 60 caracteres, espaços colapsados. */
const catalogNameSchema = trimmedText(2, 60).transform((value) => value.replace(/\s+/g, ' '));

/** Uma secretaria do catálogo geral, com quantas prefeituras a têm ligada. */
export const catalogEntrySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  active: z.boolean(),
  origin: z.enum(DEPARTMENT_CATALOG_ORIGINS),
  /** Referência fixa das entradas usadas pelas categorias padrão; `null` nas demais. */
  systemKey: z.string().nullable().default(null),
  tenantCount: z.number().int(),
});
export type CatalogEntry = z.infer<typeof catalogEntrySchema>;

export const departmentCatalogResponseSchema = z.object({
  items: z.array(catalogEntrySchema),
});
export type DepartmentCatalogResponse = z.infer<typeof departmentCatalogResponseSchema>;

export const catalogEntryCreateBodySchema = z.strictObject({
  name: catalogNameSchema,
  description: optionalNullableText(STATION_DESCRIPTION_MAX),
});
export type CatalogEntryCreateBody = z.input<typeof catalogEntryCreateBodySchema>;

export const catalogEntryUpdateBodySchema = z
  .strictObject({
    name: catalogNameSchema.optional(),
    description: optionalPatchText(STATION_DESCRIPTION_MAX),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: 'Informe ao menos um campo.',
  });
export type CatalogEntryUpdateBody = z.input<typeof catalogEntryUpdateBodySchema>;

/**
 * Recusas do catálogo; `catalog_name_taken` traz a entrada que já tem o nome e se ela está ativa
 * (desativada, a tela não oferece ligá-la).
 */
export const catalogRefusalSchema = z.object({
  code: z.string(),
  catalogId: z.uuid().optional(),
  catalogActive: z.boolean().optional(),
});
export type CatalogRefusal = z.infer<typeof catalogRefusalSchema>;

export const stationRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: departmentKindSchema,
  /** Ligada na prefeitura. */
  active: z.boolean(),
  description: z.string().nullable(),
  /** Entrada do catálogo; nula só na secretaria central. */
  catalogId: z.uuid().nullable(),
  categoryCount: z.number().int(),
  /**
   * Só as ativas: as quatro contagens que prendem a secretaria (`activeCategoryCount`, `teamCount`,
   * `managerCount`, `publishedWorkflowCount`) são as da recusa `station_in_use`, e o backoffice
   * recusa desligar antes do clique.
   */
  activeCategoryCount: z.number().int(),
  teamCount: z.number().int(),
  managerCount: z.number().int(),
  publishedWorkflowCount: z.number().int(),
});
export type StationRow = z.infer<typeof stationRowSchema>;

export const stationsResponseSchema = z.object({
  items: z.array(stationRowSchema),
});
export type StationsResponse = z.infer<typeof stationsResponseSchema>;

/** Máximo de secretarias do catálogo ligadas numa chamada. */
export const STATION_LINK_MAX = 100;

/**
 * Ligar secretarias numa prefeitura: várias do catálogo de uma vez (as desligadas voltam), ou uma
 * nova, que entra no catálogo geral e já fica ligada.
 */
export const stationCreateBodySchema = z.union([
  z.strictObject({
    catalogIds: z.array(z.uuid()).min(1).max(STATION_LINK_MAX),
  }),
  z.strictObject({
    name: catalogNameSchema,
    description: optionalNullableText(STATION_DESCRIPTION_MAX),
  }),
]);
export type StationCreateBody = z.input<typeof stationCreateBodySchema>;

/** Nome só na secretaria central (nas demais vem do catálogo). Sem promoção a central. */
export const stationUpdateBodySchema = z
  .strictObject({
    name: trimmedText(2, 60).optional(),
    description: optionalPatchText(STATION_DESCRIPTION_MAX),
    active: z.boolean().optional(),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: 'Informe ao menos um campo.',
  });
export type StationUpdateBody = z.input<typeof stationUpdateBodySchema>;

/** O que ainda usa a secretaria e impede desligá-la. */
export const stationInUseSchema = z.object({
  categories: z.number().int(),
  teams: z.number().int(),
  managers: z.number().int(),
  publishedWorkflows: z.number().int(),
});
export type StationInUse = z.infer<typeof stationInUseSchema>;

/** Recusas das secretarias da prefeitura, com o detalhe que cada uma precisa. */
export const stationRefusalSchema = z.object({
  code: z.string(),
  inUse: stationInUseSchema.optional(),
  catalogId: z.uuid().optional(),
  catalogActive: z.boolean().optional(),
});
export type StationRefusalBody = z.infer<typeof stationRefusalSchema>;

// ── Schemas de API: Workflows (Backoffice + Leitura no Painel) ────────────

export const workflowStepDetailSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  name: z.string(),
  stepType: workflowStepTypeSchema,
  departmentId: z.uuid().nullable(),
  departmentName: z.string().nullable(),
  useCategoryDepartment: z.boolean(),
  publicStatus: requestStatusSchema,
  slaDays: z.number().int().nullable(),
  isInitial: z.boolean(),
  visibleToCitizen: z.boolean(),
  position: stepPositionSchema,
  sortOrder: z.number().int(),
});
export type WorkflowStepDetail = z.infer<typeof workflowStepDetailSchema>;

export const workflowTransitionDetailSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  label: z.string(),
  fromStepId: z.uuid(),
  fromStepKey: z.string(),
  toStepId: z.uuid(),
  toStepKey: z.string(),
  trigger: workflowTransitionTriggerSchema,
  allowedActors: z.array(workflowTransitionActorSchema),
  requirements: transitionRequirementsSchema,
  visibleToCitizen: z.boolean(),
  autoAfterDays: z.number().int().nullable(),
  sortOrder: z.number().int(),
});
export type WorkflowTransitionDetail = z.infer<typeof workflowTransitionDetailSchema>;

export const workflowVersionDetailSchema = z.object({
  id: z.uuid(),
  versionNumber: z.number().int(),
  status: workflowVersionStatusSchema,
  publishedAt: z.iso.datetime().nullable(),
  publishedByName: z.string().nullable(),
  activeInstanceCount: z.number().int(),
  steps: z.array(workflowStepDetailSchema),
  transitions: z.array(workflowTransitionDetailSchema),
});
export type WorkflowVersionDetail = z.infer<typeof workflowVersionDetailSchema>;

export const workflowVersionCountSchema = z.object({
  versionId: z.uuid(),
  versionNumber: z.number().int(),
  status: workflowVersionStatusSchema,
  activeInstanceCount: z.number().int(),
});
export type WorkflowVersionCount = z.infer<typeof workflowVersionCountSchema>;

export const workflowSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  isDefault: z.boolean(),
  sourceTemplateVersionId: z.uuid().nullable(),
  publishedVersionNumber: z.number().int().nullable(),
  hasDraft: z.boolean(),
  categories: z.array(z.object({ id: z.uuid(), name: z.string() })),
  versions: z.array(workflowVersionCountSchema),
});
export type WorkflowSummary = z.infer<typeof workflowSummarySchema>;

export const workflowsResponseSchema = z.object({
  items: z.array(workflowSummarySchema),
});
export type WorkflowsResponse = z.infer<typeof workflowsResponseSchema>;

export const workflowDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  isDefault: z.boolean(),
  sourceTemplateVersionId: z.uuid().nullable(),
  categories: z.array(z.object({ id: z.uuid(), name: z.string() })),
  versions: z.array(workflowVersionDetailSchema),
});
export type WorkflowDetail = z.infer<typeof workflowDetailSchema>;

export const workflowCreateBodySchema = z.object({
  name: trimmedText(2, WORKFLOW_NAME_MAX),
  description: optionalNullableText(WORKFLOW_DESCRIPTION_MAX),
});
export type WorkflowCreateBody = z.input<typeof workflowCreateBodySchema>;

/** Clonar recebe o mesmo corpo de criar: o nome e a descrição da cópia. */
export const workflowCloneBodySchema = workflowCreateBodySchema;
export type WorkflowCloneBody = WorkflowCreateBody;

/**
 * Definição da cópia de um workflow: igual à original, inclusive as chaves (o painel procura
 * `atribuir`, `recusar`…). Só muda o "posto da categoria", que vale apenas no Fluxo padrão: essas
 * etapas vêm sem posto, e a validação pede um antes de publicar.
 */
export function toCloneDefinition(definition: WorkflowDefinitionInput): WorkflowDefinitionInput {
  return {
    steps: definition.steps.map((step) => ({
      ...step,
      position: step.position ? { ...step.position } : null,
      ...(step.useCategoryDepartment && { useCategoryDepartment: false, departmentId: null }),
    })),
    transitions: definition.transitions.map((transition) => ({
      ...transition,
      allowedActors: [...transition.allowedActors],
      requirements: { ...transition.requirements },
    })),
  };
}

export const workflowDraftSaveBodySchema = z.object({
  name: trimmedText(2, WORKFLOW_NAME_MAX).optional(),
  description: optionalPatchText(WORKFLOW_DESCRIPTION_MAX),
  steps: z.array(workflowStepInputSchema).min(1),
  transitions: z.array(workflowTransitionInputSchema),
});
export type WorkflowDraftSaveBody = z.input<typeof workflowDraftSaveBodySchema>;

// ── Schemas de API: Motor de Workflow no Painel ───────────────────────────

export const availableWorkflowTransitionSchema = z.object({
  id: z.uuid(),
  key: z.string(),
  label: z.string(),
  toStepId: z.uuid(),
  toStepKey: z.string(),
  toStepName: z.string(),
  toStepType: workflowStepTypeSchema,
  /** O que o cidadão vê na etapa de destino: `rejected` marca a recusa, que pede o motivo público. */
  toPublicStatus: requestStatusSchema.nullable().default(null),
  /** Prazo configurado da etapa de destino (dias); é o padrão da data ao entrar em campo. */
  toStepSlaDays: z.number().int().nullable().default(null),
  toDepartmentId: z.uuid().nullable(),
  toDepartmentName: z.string().nullable(),
  requirements: transitionRequirementsSchema,
  visibleToCitizen: z.boolean(),
});
export type AvailableWorkflowTransition = z.infer<typeof availableWorkflowTransitionSchema>;

export const occurrenceStepEventRowSchema = z.object({
  id: z.uuid(),
  eventKind: workflowEventKindSchema,
  fromStepId: z.uuid().nullable(),
  fromStepName: z.string().nullable(),
  toStepId: z.uuid().nullable(),
  toStepName: z.string().nullable(),
  fromDepartmentName: z.string().nullable(),
  toDepartmentName: z.string().nullable(),
  transitionKey: z.string().nullable(),
  transitionLabel: z.string().nullable(),
  /**
   * Gatilho da transição (`citizen_contest`, `field_complete`...); null fora de `transition` ou
   * em transição apagada. O painel o usa para mostrar a contestação pendente (J01).
   */
  trigger: workflowTransitionTriggerSchema.nullable().default(null),
  actorName: z.string().nullable(),
  comment: z.string().nullable(),
  visibleToCitizen: z.boolean(),
  /**
   * Só no evento `enter`, de onde veio a ocorrência: `citizen` (aberta pelo cidadão, na etapa
   * inicial), `split` (separada de outra no painel) ou `backfill` (entrada gravada depois, para
   * ocorrência anterior ao workflow: sem autor, e a etapa é a do momento do preenchimento).
   * `null` nos demais eventos.
   */
  opening: z.enum(['citizen', 'split', 'backfill']).nullable().default(null),
  /**
   * Roteiro do evento (#13): na atribuição, a entrada (com a posição); em `route_removed`, de
   * qual roteiro a parada saiu (sem posição). `null` nos demais.
   */
  route: z
    .object({ id: z.uuid(), name: z.string(), position: z.number().int().nullable() })
    .nullable()
    .default(null),
  /** Fotos anexadas na transição (#11): links temporários de leitura, na ordem do envio. */
  photoUrls: z.array(z.string()).default([]),
  createdAt: z.iso.datetime(),
});
export type OccurrenceStepEventRow = z.infer<typeof occurrenceStepEventRowSchema>;

export const occurrenceWorkflowSchema = z.object({
  instanceId: z.uuid(),
  workflowId: z.uuid(),
  workflowName: z.string(),
  versionId: z.uuid(),
  versionNumber: z.number().int(),
  currentStep: z.object({
    id: z.uuid(),
    key: z.string(),
    name: z.string(),
    stepType: workflowStepTypeSchema,
    publicStatus: requestStatusSchema,
    departmentId: z.uuid().nullable(),
    departmentName: z.string().nullable(),
    slaDays: z.number().int().nullable(),
    visibleToCitizen: z.boolean(),
  }),
  stepDueAt: z.iso.datetime().nullable(),
  enteredAt: z.iso.datetime(),
  closedAt: z.iso.datetime().nullable(),
  needsFieldAssignment: z.boolean(),
  availableTransitions: z.array(availableWorkflowTransitionSchema),
  history: z.array(occurrenceStepEventRowSchema),
});
export type OccurrenceWorkflow = z.infer<typeof occurrenceWorkflowSchema>;

export const workflowTransitionBodySchema = z.object({
  transition: workflowKeySchema,
  comment: optionalNullableText(TRANSITION_COMMENT_MAX),
  reason: optionalNullableText(TRANSITION_REASON_MAX),
  teamId: z.uuid().nullable().optional(),
  dueDate: z.iso.date().nullable().optional(),
  instructions: optionalNullableText(TRANSITION_COMMENT_MAX),
  photoKeys: z.array(z.string().min(1)).max(5).optional(),
  publishedPhotoIds: z.array(z.uuid()).optional(),
  publicNote: optionalNullableText(TRANSITION_COMMENT_MAX),
});
export type WorkflowTransitionBody = z.input<typeof workflowTransitionBodySchema>;

export const workflowTransitionResponseSchema = z.object({
  occurrenceId: z.uuid(),
  instanceId: z.uuid(),
  currentStepId: z.uuid(),
  currentStepKey: z.string(),
  currentStepName: z.string(),
  currentDepartmentId: z.uuid().nullable(),
  stepDueAt: z.iso.datetime().nullable(),
  workOrderId: z.uuid().nullable(),
});
export type WorkflowTransitionResponse = z.infer<typeof workflowTransitionResponseSchema>;

export const reclassifyBodySchema = z.object({
  categoryId: z.uuid(),
  reason: optionalNullableText(TRANSITION_REASON_MAX),
});
export type ReclassifyBody = z.input<typeof reclassifyBodySchema>;

export const reclassifyResponseSchema = z.object({
  occurrenceId: z.uuid(),
  categoryId: z.uuid(),
  workflowChanged: z.boolean(),
  instanceId: z.uuid(),
  currentStepId: z.uuid(),
  currentStepName: z.string(),
});
export type ReclassifyResponse = z.infer<typeof reclassifyResponseSchema>;

export const stationQueueQuerySchema = z.object({
  categoryId: z.uuid().optional(),
  stepType: z.enum(['review', 'field']).optional(),
  ...queueSortFields(STATION_QUEUE_SORTS),
});
export type StationQueueQuery = z.infer<typeof stationQueueQuerySchema>;

export const stationQueueItemSchema = z.object({
  occurrenceId: z.uuid(),
  protocol: z.string(),
  categoryId: z.uuid(),
  categoryName: z.string(),
  icon: z.string().nullable(),
  iconGroup: z.enum(ICON_GROUPS),
  address: z.string().nullable(),
  workflowName: z.string(),
  stepId: z.uuid(),
  stepKey: z.string(),
  stepName: z.string(),
  stepType: workflowStepTypeSchema,
  stepDueAt: z.iso.datetime().nullable(),
  enteredAt: z.iso.datetime(),
  /** Abertura: o relato não cancelado mais antigo da ocorrência (#49). */
  openedAt: z.iso.datetime(),
  requestCount: z.number().int(),
  /** Algum relato não cancelado indicou risco nas perguntas da abertura (#11). */
  hasRisk: z.boolean().default(false),
  activeWorkOrder: z
    .object({
      id: z.uuid(),
      status: workOrderStatusSchema,
      teamName: z.string(),
    })
    .nullable(),
});
export type StationQueueItem = z.infer<typeof stationQueueItemSchema>;

export const stationQueueResponseSchema = z.object({
  stationId: z.uuid(),
  stationName: z.string(),
  total: z.number().int(),
  items: z.array(stationQueueItemSchema),
});
export type StationQueueResponse = z.infer<typeof stationQueueResponseSchema>;

export const panelWorkflowReadOnlySchema = z.object({
  workflowId: z.uuid(),
  workflowName: z.string(),
  versionId: z.uuid(),
  versionNumber: z.number().int(),
  steps: z.array(workflowStepDetailSchema),
  transitions: z.array(workflowTransitionDetailSchema),
});
export type PanelWorkflowReadOnly = z.infer<typeof panelWorkflowReadOnlySchema>;

// ── Schemas de API: Templates e Migração entre Versões (Fase 4) ───────────

export const workflowTemplateVersionSchema = z.object({
  id: z.uuid(),
  versionNumber: z.number().int(),
  definition: workflowTemplateDefinitionSchema,
  publishedAt: z.iso.datetime(),
  publishedByName: z.string().nullable(),
});
export type WorkflowTemplateVersion = z.infer<typeof workflowTemplateVersionSchema>;

export const workflowTemplateSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  suggestedCategory: z.string().nullable(),
  latestVersionNumber: z.number().int().nullable(),
  latestVersionId: z.uuid().nullable(),
  stationRoles: z.array(z.string()),
  updatedAt: z.iso.datetime(),
});
export type WorkflowTemplateSummary = z.infer<typeof workflowTemplateSummarySchema>;

export const workflowTemplatesResponseSchema = z.object({
  items: z.array(workflowTemplateSummarySchema),
});
export type WorkflowTemplatesResponse = z.infer<typeof workflowTemplatesResponseSchema>;

export const workflowTemplateDetailSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  description: z.string().nullable(),
  suggestedCategory: z.string().nullable(),
  versions: z.array(workflowTemplateVersionSchema),
});
export type WorkflowTemplateDetail = z.infer<typeof workflowTemplateDetailSchema>;

export const workflowTemplateCreateBodySchema = z.object({
  name: trimmedText(2, WORKFLOW_NAME_MAX),
  description: optionalNullableText(WORKFLOW_DESCRIPTION_MAX),
  suggestedCategory: optionalNullableText(80),
});
export type WorkflowTemplateCreateBody = z.input<typeof workflowTemplateCreateBodySchema>;

export const workflowTemplateUpdateBodySchema = z
  .object({
    name: trimmedText(2, WORKFLOW_NAME_MAX).optional(),
    description: optionalPatchText(WORKFLOW_DESCRIPTION_MAX),
    suggestedCategory: optionalPatchText(80),
  })
  .refine((body) => Object.values(body).some((v) => v !== undefined), {
    message: 'Informe ao menos um campo.',
  });
export type WorkflowTemplateUpdateBody = z.input<typeof workflowTemplateUpdateBodySchema>;

export const workflowTemplateVersionCreateBodySchema = workflowTemplateDefinitionSchema;
export type WorkflowTemplateVersionCreateBody = z.input<
  typeof workflowTemplateVersionCreateBodySchema
>;

export const applyTemplateBodySchema = z.object({
  templateVersionId: z.uuid(),
  name: trimmedText(2, WORKFLOW_NAME_MAX),
  description: optionalNullableText(WORKFLOW_DESCRIPTION_MAX),
  roleMapping: z.record(z.string(), z.uuid()),
  publishImmediately: z.boolean().default(false),
});
export type ApplyTemplateBody = z.input<typeof applyTemplateBodySchema>;

export const versionActiveStepsResponseSchema = z.object({
  versionId: z.uuid(),
  versionNumber: z.number().int(),
  totalActive: z.number().int(),
  steps: z.array(
    z.object({
      stepId: z.uuid(),
      stepKey: z.string(),
      stepName: z.string(),
      stepType: workflowStepTypeSchema,
      departmentName: z.string().nullable(),
      activeCount: z.number().int(),
    }),
  ),
});
export type VersionActiveStepsResponse = z.infer<typeof versionActiveStepsResponseSchema>;

export const migrateInstancesBodySchema = z.object({
  fromVersionId: z.uuid(),
  toVersionId: z.uuid(),
  stepMapping: z.record(z.uuid(), z.uuid()),
});
export type MigrateInstancesBody = z.infer<typeof migrateInstancesBodySchema>;

export const migrateInstancesResponseSchema = z.object({
  migratedCount: z.number().int(),
});
export type MigrateInstancesResponse = z.infer<typeof migrateInstancesResponseSchema>;
