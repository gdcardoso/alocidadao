import { z } from 'zod';
import {
  ACTIVITY_CLUSTER_RADIUS_MAX_M,
  ACTIVITY_ICON_KEYS,
  ACTIVITY_MODES,
  ACTIVITY_PROBLEMS_MAX,
  CATALOG_NAME_MAX,
  PROBLEM_NAME_MAX,
  ZONES,
  catalogNameKey,
  formDefinitionSchema,
  linkUrlSchema,
} from './activity-catalog.js';
import { ICON_GROUPS } from './enums.js';
import { DEADLINE_DAYS_MAX } from './panel-admin.js';

/**
 * Rotas do backoffice para o catálogo de atividades e a liberação por prefeitura (tarefa 2.0 de
 * tasks/prd-catalogo-atividades). A equipe Alô Cidadão lê; só o Admin da plataforma grava.
 */

const iconGroupSchema = z.enum(ICON_GROUPS);
const catalogName = (max: number) => z.string().trim().min(2).max(max);
const count = z.number().int();

/** `?includeInactive=true` traz também os excluídos ("Mostrar excluídos", RF-27). */
export const catalogListQuerySchema = z.object({
  includeInactive: z
    .enum(['true', 'false'])
    .optional()
    .transform((value) => value === 'true'),
});
export type CatalogListQuery = z.input<typeof catalogListQuerySchema>;

const activeOnly = { active: z.boolean() };

/** Recusas comuns às rotas do catálogo de atividades. */
export const activityCatalogRefusalSchema = z.object({
  code: z.string(),
  /** Item que já tem o nome pedido (sem diferenciar maiúsculas, acentos e espaços). */
  existing: z.object({ id: z.uuid(), active: z.boolean() }).optional(),
  /** O que ainda usa o item que não pode sair (RF-28). */
  inUse: z
    .object({
      activities: z.array(z.object({ id: z.uuid(), name: z.string() })),
    })
    .optional(),
  /** Nome do problema novo que já existe no catálogo. */
  problemName: z.string().optional(),
});
export type ActivityCatalogRefusal = z.infer<typeof activityCatalogRefusalSchema>;

const activityRef = z.object({ id: z.uuid(), name: z.string() });

// ── Categorias internas ──

export const activityGroupSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  /** Cor dos ícones das atividades da categoria. */
  iconGroup: iconGroupSchema,
  active: z.boolean(),
  /** Atividades ativas da categoria. */
  activityCount: count,
});
export type ActivityGroup = z.infer<typeof activityGroupSchema>;

export const activityGroupsResponseSchema = z.object({ items: z.array(activityGroupSchema) });
export type ActivityGroupsResponse = z.infer<typeof activityGroupsResponseSchema>;

export const activityGroupCreateBodySchema = z.object({
  name: catalogName(CATALOG_NAME_MAX),
  iconGroup: iconGroupSchema,
});
export type ActivityGroupCreateBody = z.infer<typeof activityGroupCreateBodySchema>;

export const activityGroupUpdateBodySchema = activityGroupCreateBodySchema
  .extend(activeOnly)
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo' });
export type ActivityGroupUpdateBody = z.infer<typeof activityGroupUpdateBodySchema>;

// ── Problemas específicos ──

export const problemSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  risk: z.boolean(),
  active: z.boolean(),
  /** Atividades ativas que usam o problema (RF-05). */
  activities: z.array(activityRef),
});
export type Problem = z.infer<typeof problemSchema>;

export const problemsResponseSchema = z.object({ items: z.array(problemSchema) });
export type ProblemsResponse = z.infer<typeof problemsResponseSchema>;

export const problemCreateBodySchema = z.object({
  name: catalogName(PROBLEM_NAME_MAX),
  risk: z.boolean(),
});
export type ProblemCreateBody = z.infer<typeof problemCreateBodySchema>;

export const problemUpdateBodySchema = problemCreateBodySchema
  .extend(activeOnly)
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo' });
export type ProblemUpdateBody = z.infer<typeof problemUpdateBodySchema>;

// ── Formulários ──

export const formSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  isDefault: z.boolean(),
  active: z.boolean(),
  fieldCount: count,
  /** Atividades ativas que usam o formulário (o padrão conta as que não escolheram nenhum). */
  activityCount: count,
});
export type FormSummary = z.infer<typeof formSummarySchema>;

export const formsResponseSchema = z.object({ items: z.array(formSummarySchema) });
export type FormsResponse = z.infer<typeof formsResponseSchema>;

export const formDetailSchema = formSummarySchema.extend({
  definition: formDefinitionSchema,
  activities: z.array(activityRef),
});
export type FormDetail = z.infer<typeof formDetailSchema>;

export const formCreateBodySchema = z.object({
  name: catalogName(CATALOG_NAME_MAX),
  definition: formDefinitionSchema,
});
export type FormCreateBody = z.infer<typeof formCreateBodySchema>;

export const formUpdateBodySchema = formCreateBodySchema
  .extend(activeOnly)
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo' });
export type FormUpdateBody = z.infer<typeof formUpdateBodySchema>;

// ── Atividades ──

const zonesSchema = z
  .array(z.enum(ZONES))
  .min(1)
  .max(2)
  .refine((zones) => new Set(zones).size === zones.length, { message: 'Zona repetida' });

export const activitySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string(),
  iconGroup: iconGroupSchema,
  /** Nulo só na atividade criada a partir de uma categoria antiga, ainda sem categoria interna. */
  groupId: z.uuid().nullable(),
  groupName: z.string().nullable(),
  zones: z.array(z.enum(ZONES)),
  /** Em ordem; os desativados ficam de fora. */
  problems: z.array(z.object({ id: z.uuid(), name: z.string(), risk: z.boolean() })),
  allowOther: z.boolean(),
  /** Nulo usa o Formulário padrão. */
  formId: z.uuid().nullable(),
  formName: z.string(),
  clusterRadiusM: count,
  mode: z.enum(ACTIVITY_MODES),
  origin: z.enum(['base', 'created']),
  active: z.boolean(),
  /** Prefeituras com a atividade liberada (ativa). */
  releasedTenantCount: count,
  /** Solicitações em aberto da atividade, em todas as prefeituras (impacto de excluir, RF-28). */
  openRequestCount: count,
});
export type Activity = z.infer<typeof activitySchema>;

export const activitiesResponseSchema = z.object({ items: z.array(activitySchema) });
export type ActivitiesResponse = z.infer<typeof activitiesResponseSchema>;

const newProblemSchema = problemCreateBodySchema;

const activityFields = {
  name: catalogName(CATALOG_NAME_MAX),
  icon: z.string().refine((key) => ACTIVITY_ICON_KEYS.has(key), { message: 'Ícone não permitido' }),
  groupId: z.uuid(),
  zones: zonesSchema,
  /** Problemas do catálogo, na ordem do select. */
  problemIds: z.array(z.uuid()).max(ACTIVITY_PROBLEMS_MAX),
  /** Problemas criados na mesma tela: entram no catálogo e vão para o fim da lista (RF-10). */
  newProblems: z.array(newProblemSchema).max(ACTIVITY_PROBLEMS_MAX),
  allowOther: z.boolean(),
  formId: z.uuid().nullable(),
  clusterRadiusM: z.number().int().min(0).max(ACTIVITY_CLUSTER_RADIUS_MAX_M),
  mode: z.enum(ACTIVITY_MODES),
};

function checkProblems(
  body: { problemIds?: string[]; newProblems?: { name: string }[] },
  ctx: z.RefinementCtx,
  requireOne: boolean,
) {
  const ids = body.problemIds ?? [];
  const added = body.newProblems ?? [];
  if (new Set(ids).size !== ids.length) {
    ctx.addIssue({ code: 'custom', message: 'duplicate_problem', path: ['problemIds'] });
  }
  const names = added.map((problem) => catalogNameKey(problem.name));
  if (new Set(names).size !== names.length) {
    ctx.addIssue({ code: 'custom', message: 'duplicate_problem', path: ['newProblems'] });
  }
  const total = ids.length + added.length;
  if (requireOne && total === 0) {
    ctx.addIssue({ code: 'custom', message: 'problems_required', path: ['problemIds'] });
  }
  if (total > ACTIVITY_PROBLEMS_MAX) {
    ctx.addIssue({ code: 'custom', message: 'too_many_problems', path: ['problemIds'] });
  }
}

export const activityCreateBodySchema = z
  .object({ ...activityFields, newProblems: activityFields.newProblems.default([]) })
  .superRefine((body, ctx) => checkProblems(body, ctx, true));
export type ActivityCreateBody = z.infer<typeof activityCreateBodySchema>;
export type ActivityCreateInput = z.input<typeof activityCreateBodySchema>;

/**
 * Só os campos enviados mudam. `problemIds` troca a lista inteira (com `newProblems` no fim);
 * `newProblems` sozinho acrescenta ao fim da lista atual.
 */
export const activityUpdateBodySchema = z
  .object({ ...activityFields, ...activeOnly })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo' })
  .superRefine((body, ctx) => {
    if (body.problemIds !== undefined) checkProblems(body, ctx, true);
    else checkProblems(body, ctx, false);
  });
export type ActivityUpdateBody = z.infer<typeof activityUpdateBodySchema>;

// ── Liberação para a prefeitura ──

export const TENANT_ACTIVITY_BATCH_MAX = 50;

export const tenantActivityLinkSchema = z.object({
  /** Campo de link do formulário da atividade. */
  fieldId: z.uuid(),
  label: z.string(),
  url: z.string().nullable(),
});
export type TenantActivityLink = z.infer<typeof tenantActivityLinkSchema>;

export const tenantActivitySchema = z.object({
  /** A liberação (`categories.id`): é o que o app envia na abertura. */
  categoryId: z.uuid(),
  activityId: z.uuid(),
  name: z.string(),
  icon: z.string(),
  iconGroup: iconGroupSchema,
  zones: z.array(z.enum(ZONES)),
  groupName: z.string().nullable(),
  mode: z.enum(ACTIVITY_MODES),
  departmentId: z.uuid(),
  departmentName: z.string(),
  deadlineDays: count,
  /** Nulo segue o workflow padrão da prefeitura. */
  workflowId: z.uuid().nullable(),
  workflowName: z.string().nullable(),
  /** Os campos de link do formulário atual, com a URL desta prefeitura. */
  links: z.array(tenantActivityLinkSchema),
  /** Campos de link sem URL: o botão não aparece no app (RF-24). */
  missingLinks: z.array(z.uuid()),
  /** Liberação ligada. Falso: retirada pela equipe ou atividade excluída do catálogo. */
  active: z.boolean(),
  /** A atividade continua no catálogo (excluída, ela não pode ser religada). */
  activityActive: z.boolean(),
  /** Solicitações em aberto nesta prefeitura. */
  openRequestCount: count,
});
export type TenantActivity = z.infer<typeof tenantActivitySchema>;

export const TENANT_ACTIVITY_BLOCKED_REASONS = ['department_missing'] as const;
export type TenantActivityBlockedReason = (typeof TENANT_ACTIVITY_BLOCKED_REASONS)[number];

export const availableActivitySchema = z.object({
  activityId: z.uuid(),
  name: z.string(),
  icon: z.string(),
  iconGroup: iconGroupSchema,
  zones: z.array(z.enum(ZONES)),
  groupId: z.uuid().nullable(),
  groupName: z.string().nullable(),
  mode: z.enum(ACTIVITY_MODES),
  /** `department_missing`: a prefeitura não tem nenhuma secretaria ligada (RF-23). */
  blockedReason: z.enum(TENANT_ACTIVITY_BLOCKED_REASONS).nullable(),
});
export type AvailableActivity = z.infer<typeof availableActivitySchema>;

export const tenantActivitiesResponseSchema = z.object({
  items: z.array(tenantActivitySchema),
  /** Atividades do catálogo ainda não liberadas (ou retiradas), para o diálogo de liberar. */
  available: z.array(availableActivitySchema),
  /** Secretarias ligadas na prefeitura: as únicas opções de secretaria. */
  departments: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** Workflows publicados da prefeitura; o padrão vem marcado. */
  workflows: z.array(z.object({ id: z.uuid(), name: z.string(), isDefault: z.boolean() })),
});
export type TenantActivitiesResponse = z.infer<typeof tenantActivitiesResponseSchema>;

const deadlineDays = z.number().int().min(1).max(DEADLINE_DAYS_MAX);

export const tenantActivityReleaseItemSchema = z.object({
  activityId: z.uuid(),
  departmentId: z.uuid(),
  deadlineDays,
  /** Nulo usa o workflow padrão da prefeitura. */
  workflowId: z.uuid().nullable(),
});
export type TenantActivityReleaseItem = z.infer<typeof tenantActivityReleaseItemSchema>;

export const tenantActivityReleaseBodySchema = z.object({
  items: z
    .array(tenantActivityReleaseItemSchema)
    .min(1)
    .max(TENANT_ACTIVITY_BATCH_MAX)
    .refine((items) => new Set(items.map((item) => item.activityId)).size === items.length, {
      message: 'Atividade repetida',
    }),
});
export type TenantActivityReleaseBody = z.infer<typeof tenantActivityReleaseBodySchema>;

/** URL de cada campo de link (só `https://`). Troca o mapa inteiro. */
export const tenantActivityLinkUrlsSchema = z.record(z.uuid(), linkUrlSchema);

export const tenantActivityUpdateBodySchema = z
  .object({
    departmentId: z.uuid(),
    deadlineDays,
    workflowId: z.uuid().nullable(),
    linkUrls: tenantActivityLinkUrlsSchema,
    /** Falso retira a liberação (RF-25); verdadeiro religa. */
    active: z.boolean(),
  })
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo' });
export type TenantActivityUpdateBody = z.infer<typeof tenantActivityUpdateBodySchema>;

/** Recusa da liberação: `activityId` diz qual item do lote foi recusado. */
export const tenantActivityRefusalSchema = z.object({
  code: z.string(),
  activityId: z.uuid().optional(),
  /** Campos de link inexistentes no formulário atual. */
  fieldIds: z.array(z.string()).optional(),
});
export type TenantActivityRefusal = z.infer<typeof tenantActivityRefusalSchema>;

/** Campos de `linkUrls` que não são campos de link do formulário (RF-24). */
export function unknownLinkFields(
  linkUrls: Readonly<Record<string, string>>,
  linkFieldIds: readonly string[],
): string[] {
  const known = new Set(linkFieldIds);
  return Object.keys(linkUrls).filter((fieldId) => !known.has(fieldId));
}

/** Zonas da atividade a partir das duas colunas do banco. */
export function activityZones(row: { zoneUrban: boolean; zoneRural: boolean }) {
  const zones: (typeof ZONES)[number][] = [];
  if (row.zoneUrban) zones.push('urban');
  if (row.zoneRural) zones.push('rural');
  return zones;
}
