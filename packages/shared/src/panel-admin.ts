import { z } from 'zod';
import { phoneSchema } from './auth.js';
import { cpfSchema } from './cpf.js';
import { PLANS } from './backoffice.js';
import { categoryQuestionSchema } from './category-questions.js';
import { ICON_GROUPS, MEMBERSHIP_STATUSES, TENANT_STATUSES, type IconGroup } from './enums.js';
import { geoPointSchema } from './geo.js';
import { PANEL_ROLES } from './panel.js';
import { departmentKindSchema } from './workflow.js';
import { workOrderStatusSchema } from './work-order-status.js';

export const NAME_MIN = 2;
export const TEAM_NAME_MAX = 80;
export const PERSON_NAME_MAX = 80;
export const CATEGORY_NAME_MAX = 60;
export const DEPARTMENT_NAME_MAX = 60;
export const BASE_ADDRESS_MAX = 200;
export const DEADLINE_DAYS_MAX = 365;
/** Limite do banco para o raio de agrupamento. */
export const CLUSTER_RADIUS_MAX_M = 500;

/** Os ícones do seed, com o nome em português para o select. */
export const CATEGORY_ICON_OPTIONS: readonly { key: string; label: string }[] = [
  { key: 'construction', label: 'Obra' },
  { key: 'lightbulb', label: 'Lâmpada' },
  { key: 'trash-2', label: 'Lixo' },
  { key: 'trees', label: 'Árvore' },
  { key: 'droplets', label: 'Água' },
  { key: 'footprints', label: 'Calçada' },
  { key: 'signpost', label: 'Placa' },
  { key: 'paw-print', label: 'Animal' },
  { key: 'circle-ellipsis', label: 'Outro' },
];

export const ICON_GROUP_LABELS: Record<IconGroup, string> = {
  infrastructure: 'Azul · infraestrutura',
  environment: 'Verde · meio ambiente',
  public_services: 'Amarelo · serviços públicos',
};

const iconGroupSchema = z.enum(ICON_GROUPS);
const membershipStatusSchema = z.enum(MEMBERSHIP_STATUSES);
const panelRoleSchema = z.enum(PANEL_ROLES);

const nameSchema = (max: number) => z.string().trim().min(NAME_MIN).max(max);

// Equipes

export const teamSummarySchema = z.object({
  id: z.uuid(),
  name: z.string(),
  departmentId: z.uuid(),
  departmentName: z.string(),
  baseAddress: z.string().nullable(),
  baseLocation: geoPointSchema.nullable(),
  agentCount: z.number().int(),
  activeAgentCount: z.number().int(),
  openWorkOrderCount: z.number().int(),
  /** Desativada: sai da atribuição e não conta para desligar a secretaria; o histórico fica. */
  active: z.boolean(),
  deactivatedAt: z.iso.datetime().nullable(),
});
export type TeamSummary = z.infer<typeof teamSummarySchema>;

/** Endereço da base → ponto (A214): a consulta e o lugar achado, para o gestor conferir no mapa. */
export const geocodeQuerySchema = z.object({ q: z.string().trim().min(3).max(BASE_ADDRESS_MAX) });
export const geocodeResponseSchema = z.object({
  result: z.object({ lat: z.number(), lng: z.number(), label: z.string() }).nullable(),
});
export type GeocodeResponse = z.infer<typeof geocodeResponseSchema>;

export const teamsResponseSchema = z.object({
  items: z.array(teamSummarySchema),
  /** Pessoas distintas ativas nas equipes da lista (quem está em duas equipes conta uma vez). */
  activeAgentCount: z.number().int(),
});
export type TeamsResponse = z.infer<typeof teamsResponseSchema>;

export const teamCreateBodySchema = z.object({
  name: nameSchema(TEAM_NAME_MAX),
  departmentId: z.uuid(),
  baseAddress: z
    .string()
    .trim()
    .max(BASE_ADDRESS_MAX)
    .nullable()
    .transform((value) => (value === null || value === '' ? null : value)),
  baseLocation: geoPointSchema.nullable(),
});
export type TeamCreateBody = z.infer<typeof teamCreateBodySchema>;

/** `departmentId` diferente do atual move a equipe para outra secretaria (#23). */
export const teamUpdateBodySchema = teamCreateBodySchema.extend({
  departmentId: z.uuid().optional(),
});
export type TeamUpdateBody = z.infer<typeof teamUpdateBodySchema>;

/** Reativar: secretaria nova obrigatória só quando a atual foi desligada. */
export const teamReactivateBodySchema = z.object({ departmentId: z.uuid().optional() });
export type TeamReactivateBody = z.infer<typeof teamReactivateBodySchema>;

export const TEAM_EVENT_KINDS = ['moved', 'deactivated', 'reactivated'] as const;
export type TeamEventKind = (typeof TEAM_EVENT_KINDS)[number];
/** Quem fez: admin ou gestor da prefeitura, ou a equipe Alô Cidadão no modo suporte. */
export const TEAM_EVENT_ACTOR_ROLES = ['tenant_admin', 'manager', 'staff'] as const;
export type TeamEventActorRole = (typeof TEAM_EVENT_ACTOR_ROLES)[number];

export const teamEventSchema = z.object({
  id: z.uuid(),
  kind: z.enum(TEAM_EVENT_KINDS),
  fromDepartmentName: z.string().nullable(),
  toDepartmentName: z.string().nullable(),
  actorName: z.string(),
  actorRole: z.enum(TEAM_EVENT_ACTOR_ROLES),
  createdAt: z.iso.datetime(),
});
export type TeamEvent = z.infer<typeof teamEventSchema>;

export const teamEventsResponseSchema = z.object({ items: z.array(teamEventSchema) });
export type TeamEventsResponse = z.infer<typeof teamEventsResponseSchema>;

/** Quantas atividades em andamento a recusa lista; `count` traz o total. */
export const TEAM_ACTIVE_WORK_LIST_MAX = 10;

export const teamActiveWorkItemSchema = z.object({
  occurrenceId: z.uuid(),
  protocol: z.string(),
  title: z.string(),
  /** Situação da atividade: o que falta muda (publicar, decidir o impedimento, reatribuir). */
  status: workOrderStatusSchema.optional(),
});
export type TeamActiveWorkItem = z.infer<typeof teamActiveWorkItemSchema>;

/**
 * Atividades em andamento da equipe (as mais antigas primeiro, até `TEAM_ACTIVE_WORK_LIST_MAX`, e o
 * total): o painel mostra a recusa antes de desativar ou mudar a secretaria, em vez de oferecer a
 * confirmação e só então recusar. A mesma lista vem na recusa (`team_has_active_work_orders`).
 */
export const teamActiveWorkResponseSchema = z.object({
  count: z.number().int(),
  items: z.array(teamActiveWorkItemSchema).max(TEAM_ACTIVE_WORK_LIST_MAX),
});
export type TeamActiveWorkResponse = z.infer<typeof teamActiveWorkResponseSchema>;

/**
 * Corpo dos erros de equipe (409/422). Campos extras por código: `items`/`count` em
 * `team_has_active_work_orders`, `inactiveTeamId` em `team_name_taken` quando o nome é de uma equipe
 * desativada, `departmentInactive` em `department_not_eligible` na reativação, `maskedEmail` em
 * `email_mismatch`. Os códigos ficam na união de erros da API (`TeamsError`), entre eles
 * `team_inactive` (mover equipe desativada) e `team_already_active` (reativar trocando a secretaria
 * de uma equipe que outra pessoa já reativou).
 */
export const teamErrorBodySchema = z.object({
  code: z.string(),
  maskedEmail: z.string().optional(),
  count: z.number().int().optional(),
  items: z.array(teamActiveWorkItemSchema).max(TEAM_ACTIVE_WORK_LIST_MAX).optional(),
  inactiveTeamId: z.uuid().optional(),
  departmentInactive: z.boolean().optional(),
});
export type TeamErrorBody = z.infer<typeof teamErrorBodySchema>;

// Agentes

/** E-mail de gestor e agente: guardado em minúsculas. */
const lowercaseEmailSchema = z.email().transform((value) => value.toLowerCase());

export const agentTeamSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  inScope: z.boolean(),
});
export type AgentTeam = z.infer<typeof agentTeamSchema>;

export const agentRowSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  phone: z.string().nullable(),
  /** Sem máscara, como na lista de gestores; nulo em agentes antigos. */
  email: z.string().nullable(),
  status: membershipStatusSchema,
  lastActiveAt: z.iso.datetime().nullable(),
  /** Todas as equipes da pessoa na prefeitura, por nome; `inScope`: no alcance de quem vê. */
  teams: z.array(agentTeamSchema),
});
export type AgentRow = z.infer<typeof agentRowSchema>;

export const agentsResponseSchema = z.object({ items: z.array(agentRowSchema) });
export type AgentsResponse = z.infer<typeof agentsResponseSchema>;

export const agentCreateBodySchema = z.object({
  name: nameSchema(PERSON_NAME_MAX),
  phone: phoneSchema,
  email: lowercaseEmailSchema,
});
export type AgentCreateBody = z.infer<typeof agentCreateBodySchema>;

export const agentUpdateBodySchema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('change_phone'), phone: phoneSchema }),
  z.object({ action: z.literal('change_email'), email: lowercaseEmailSchema }),
  z.object({ action: z.literal('add_team'), teamId: z.uuid() }),
  z.object({ action: z.literal('remove_team'), teamId: z.uuid() }),
  z.object({ action: z.literal('deactivate') }),
  z.object({ action: z.literal('reactivate') }),
]);
export type AgentUpdateBody = z.infer<typeof agentUpdateBodySchema>;

/** Resposta de "Reenviar convite" (gestor, agente e equipe Alô Cidadão). */
export const inviteResendResponseSchema = z.object({ maskedEmail: z.string() });
export type InviteResendResponse = z.infer<typeof inviteResendResponseSchema>;

// Gestores

export const managerRowSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  /** 11 dígitos; a tela mascara com `maskCpf`. */
  cpf: z.string().nullable(),
  email: z.string().nullable(),
  role: panelRoleSchema,
  status: membershipStatusSchema,
  departments: z.array(z.object({ id: z.uuid(), name: z.string() })),
  /** Último acesso ao painel; nulo enquanto nunca entrou (convidado, A259). */
  lastActiveAt: z.iso.datetime().nullable().optional(),
});
export type ManagerRow = z.infer<typeof managerRowSchema>;

export const managersResponseSchema = z.object({ items: z.array(managerRowSchema) });
export type ManagersResponse = z.infer<typeof managersResponseSchema>;

// Gestores vistos pela equipe interna (CPF e e-mail já mascarados na API)

export const staffManagerRowSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  cpfMasked: z.string().nullable(),
  emailMasked: z.string().nullable(),
  role: panelRoleSchema,
  status: membershipStatusSchema,
  departments: z.array(z.object({ id: z.uuid(), name: z.string() })),
});
export type StaffManagerRow = z.infer<typeof staffManagerRowSchema>;

export const staffManagersResponseSchema = z.object({ items: z.array(staffManagerRowSchema) });
export type StaffManagersResponse = z.infer<typeof staffManagersResponseSchema>;

const managerEmailSchema = lowercaseEmailSchema;
const departmentIdsSchema = z.array(z.uuid()).min(1);

export const managerCreateBodySchema = z.object({
  name: nameSchema(PERSON_NAME_MAX),
  cpf: cpfSchema,
  email: managerEmailSchema,
  departmentIds: departmentIdsSchema,
});
export type ManagerCreateBody = z.infer<typeof managerCreateBodySchema>;

export const managerUpdateBodySchema = z.discriminatedUnion('action', [
  z.object({
    action: z.literal('update'),
    email: managerEmailSchema,
    departmentIds: departmentIdsSchema,
  }),
  z.object({ action: z.literal('deactivate') }),
  z.object({ action: z.literal('reactivate') }),
]);
export type ManagerUpdateBody = z.infer<typeof managerUpdateBodySchema>;

// Categorias

export const categoryRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  icon: z.string().nullable(),
  iconGroup: iconGroupSchema,
  departmentId: z.uuid(),
  departmentName: z.string(),
  workflowId: z.uuid().nullable().default(null),
  workflowName: z.string().nullable().default(null),
  defaultDeadlineDays: z.number().int(),
  clusterRadiusM: z.number(),
  active: z.boolean(),
  /** Perguntas da abertura (#11): a prefeitura só lê; a equipe Alô Cidadão edita no backoffice. */
  questions: z.array(categoryQuestionSchema).default([]),
});
export type CategoryRow = z.infer<typeof categoryRowSchema>;

export const categoriesResponseSchema = z.object({ items: z.array(categoryRowSchema) });
export type CategoriesResponse = z.infer<typeof categoriesResponseSchema>;

const ICON_KEYS = CATEGORY_ICON_OPTIONS.map((option) => option.key);

export const categoryCreateBodySchema = z.object({
  name: nameSchema(CATEGORY_NAME_MAX),
  icon: z.string().refine((key) => ICON_KEYS.includes(key), { message: 'Ícone não permitido' }),
  iconGroup: iconGroupSchema,
  departmentId: z.uuid(),
  defaultDeadlineDays: z.number().int().min(1).max(DEADLINE_DAYS_MAX),
  active: z.boolean(),
});
export type CategoryCreateBody = z.infer<typeof categoryCreateBodySchema>;

export const categoryUpdateBodySchema = categoryCreateBodySchema
  .partial()
  .refine((body) => Object.keys(body).length > 0, { message: 'Informe ao menos um campo' });
export type CategoryUpdateBody = z.infer<typeof categoryUpdateBodySchema>;

/**
 * Raio de duplicidade da categoria (#12): parâmetro da prefeitura que só o Admin da plataforma
 * altera, no backoffice. O painel da prefeitura mostra o valor e não o edita.
 */
export const categoryClusterRadiusUpdateBodySchema = z.object({
  clusterRadiusM: z.number().int().min(1).max(CLUSTER_RADIUS_MAX_M),
});
export type CategoryClusterRadiusUpdateBody = z.infer<typeof categoryClusterRadiusUpdateBodySchema>;

// Setores

export const departmentRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  kind: departmentKindSchema.default('regular'),
  active: z.boolean().default(true),
  description: z.string().nullable().default(null),
  categoryCount: z.number().int(),
  teamCount: z.number().int(),
  managerCount: z.number().int(),
});
export type DepartmentRow = z.infer<typeof departmentRowSchema>;

export const departmentsResponseSchema = z.object({ items: z.array(departmentRowSchema) });
export type DepartmentsResponse = z.infer<typeof departmentsResponseSchema>;

export const departmentBodySchema = z.object({ name: nameSchema(DEPARTMENT_NAME_MAX) });
export type DepartmentBody = z.infer<typeof departmentBodySchema>;

// Dados da prefeitura (leitura; quem altera é a equipe interna)

export const tenantProfileSchema = z.object({
  displayName: z.string(),
  city: z.string(),
  state: z.string(),
  ibgeCode: z.string(),
  centralPhone: z.string().nullable(),
  status: z.enum(TENANT_STATUSES),
  contract: z
    .object({
      plan: z.enum(PLANS),
      startsOn: z.string(),
      endsOn: z.string().nullable(),
      includedPanelUsers: z.number().int(),
    })
    .nullable(),
  panelUserCount: z.number().int(),
  neighborhoods: z.object({
    count: z.number().int(),
    source: z.enum(['ibge', 'tenant']).nullable(),
  }),
});
export type TenantProfile = z.infer<typeof tenantProfileSchema>;
