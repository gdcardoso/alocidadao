import { z } from 'zod';
import { BURACO_SUGGESTED_QUESTIONS, type CategoryQuestion } from './category-questions.js';
import { cpfSchema } from './cpf.js';
import {
  COMMERCIAL_STATUSES,
  TENANT_STATUSES,
  type CommercialStatus,
  type IconGroup,
  type TenantStatus,
} from './enums.js';
import { PLATFORM_ROLES, type PlatformRole } from './roles.js';

// Backoffice da equipe interna (Planos 6a e 6b): prefeituras, contrato, auditoria, interesse por cidade, equipe e conta congelada.

export const INCLUDED_USERS_MAX = 10000;

export const PLANS = ['essential', 'complete'] as const;
export type Plan = (typeof PLANS)[number];

export const PLAN_LABELS: Record<Plan, string> = {
  essential: 'Essencial',
  complete: 'Completo',
};

export const TENANT_STATUS_LABELS: Record<TenantStatus, string> = {
  onboarding: 'Em implantação',
  active: 'Ativa',
  suspended: 'Suspensa',
};

export const PLATFORM_ROLE_LABELS: Record<PlatformRole, string> = {
  admin: 'Admin',
  support: 'Suporte',
};

export const COMMERCIAL_STATUS_LABELS: Record<CommercialStatus, string> = {
  new: 'Sem contato',
  contacted: 'Contatado',
  proposal_sent: 'Proposta enviada',
  negotiating: 'Em negociação',
  won: 'Fechado',
  lost: 'Perdido',
};

/** Ações gravadas em `staff_audit_events`. */
export const STAFF_AUDIT_ACTIONS = [
  'support.enter',
  'support.leave',
  'tenant.create',
  'tenant.activate',
  'tenant.suspend',
  'tenant.reactivate',
  'tenant.contract_update',
  'tenant.neighborhoods_replace',
  'tenant.neighborhoods_reset',
  'occurrence.assign',
  'occurrence.reject',
  'occurrence.merge',
  'occurrence.dismiss_suggestion',
  'occurrence.split',
  'work_order.publish',
  'work_order.rework',
  'work_order.reassign',
  'work_order.reschedule',
  'field_report.dismiss',
  'team.create',
  'team.update',
  'team.move',
  'team.deactivate',
  'team.reactivate',
  'agent.create',
  'agent.update',
  'agent.phone_change',
  'manager.create',
  'manager.update',
  'manager.email_change',
  'category.create',
  'category.update',
  'department.create',
  'department.update',
  'staff.create',
  'staff.update',
  'staff.role_change',
  'staff.remove',
  'lead.update',
  'account.recover',
  'account.release_cpf',
  'tenant.citizens_view',
  'invite.resend',
  'agent.email_change',
  'site.contact_update',
  'station.create',
  'station.update',
  'station.deactivate',
  'station.reactivate',
  'station.link',
  'station.unlink',
  'department_catalog.create',
  'department_catalog.update',
  'department_catalog.deactivate',
  'department_catalog.reactivate',
  'workflow.create',
  'workflow.draft_save',
  'workflow.draft_discard',
  'workflow.publish',
  'workflow.migrate_instances',
  'workflow.apply_template',
  'workflow.clone',
  'workflow_template.create',
  'workflow_template.update',
  'workflow_template.version_publish',
  'category.workflow_update',
  'category.cluster_radius_update',
  'category.questions_update',
  'occurrence.transition',
  'occurrence.reclassify',
  'route.create',
  'route.reorder',
  'route.remove_stop',
] as const;
export type StaffAuditAction = (typeof STAFF_AUDIT_ACTIONS)[number];

/**
 * Ações que só consultam (entrar e sair do suporte, ver cidadãos): ficam fora de "só mudanças" na
 * Auditoria e do cartão "Últimas ações" (A280, A288). A migração 0067 lista as mesmas.
 */
export const AUDIT_READ_ONLY_ACTIONS: StaffAuditAction[] = [
  'support.enter',
  'support.leave',
  'tenant.citizens_view',
];

export const STAFF_AUDIT_ACTION_LABELS: Record<StaffAuditAction, string> = {
  'support.enter': 'Entrou no painel (suporte)',
  'support.leave': 'Saiu do painel',
  'tenant.create': 'Criou a prefeitura',
  'tenant.activate': 'Ativou a prefeitura',
  'tenant.suspend': 'Suspendeu a prefeitura',
  'tenant.reactivate': 'Reativou a prefeitura',
  'tenant.contract_update': 'Editou o contrato',
  'tenant.neighborhoods_replace': 'Carregou os bairros',
  'tenant.neighborhoods_reset': 'Voltou para a malha do IBGE',
  'occurrence.assign': 'Atribuiu uma ocorrência',
  'occurrence.reject': 'Recusou uma ocorrência',
  'occurrence.merge': 'Juntou ocorrências',
  'occurrence.dismiss_suggestion': 'Descartou uma sugestão de junção',
  'occurrence.split': 'Separou relatos',
  'work_order.publish': 'Publicou um atendimento',
  'work_order.rework': 'Devolveu um atendimento ao agente',
  'work_order.reassign': 'Reatribuiu uma atividade',
  'work_order.reschedule': 'Reagendou uma atividade',
  'field_report.dismiss': 'Dispensou um registro de campo',
  'team.create': 'Criou uma equipe',
  'team.update': 'Editou uma equipe',
  'team.move': 'Mudou a secretaria de uma equipe',
  'team.deactivate': 'Desativou uma equipe',
  'team.reactivate': 'Reativou uma equipe',
  'agent.create': 'Adicionou um agente',
  'agent.update': 'Alterou um agente',
  'agent.phone_change': 'Trocou o celular de um agente',
  'manager.create': 'Cadastrou um gestor',
  'manager.update': 'Alterou um gestor',
  'manager.email_change': 'Trocou o e-mail de um gestor',
  'category.create': 'Criou uma categoria',
  'category.update': 'Alterou uma categoria',
  'department.create': 'Criou uma secretaria',
  'department.update': 'Alterou uma secretaria',
  'staff.create': 'Adicionou uma pessoa à equipe',
  'staff.update': 'Editou uma pessoa da equipe',
  'staff.role_change': 'Trocou o papel de uma pessoa da equipe',
  'staff.remove': 'Removeu uma pessoa da equipe',
  'lead.update': 'Mudou a situação comercial',
  'account.recover': 'Recuperou uma conta congelada',
  'account.release_cpf': 'Liberou o CPF de uma conta congelada',
  'tenant.citizens_view': 'Consultou os cidadãos',
  'invite.resend': 'Reenviou um convite',
  'agent.email_change': 'Trocou o e-mail de um agente',
  'site.contact_update': 'Alterou o contato do site',
  'station.create': 'Criou uma secretaria',
  'station.update': 'Alterou uma secretaria',
  'station.deactivate': 'Desativou uma secretaria',
  'station.reactivate': 'Reativou uma secretaria',
  'station.link': 'Ligou uma secretaria',
  'station.unlink': 'Desligou uma secretaria',
  'department_catalog.create': 'Criou uma secretaria no catálogo',
  'department_catalog.update': 'Alterou uma secretaria do catálogo',
  'department_catalog.deactivate': 'Desativou uma secretaria do catálogo',
  'department_catalog.reactivate': 'Reativou uma secretaria do catálogo',
  'workflow.create': 'Criou um workflow',
  'workflow.draft_save': 'Salvou rascunho de workflow',
  'workflow.draft_discard': 'Descartou rascunho de workflow',
  'workflow.publish': 'Publicou versão de workflow',
  'workflow.migrate_instances': 'Migrou ocorrências entre versões de workflow',
  'workflow.apply_template': 'Aplicou template de workflow',
  'workflow.clone': 'Clonou um workflow',
  'workflow_template.create': 'Criou um template de workflow',
  'workflow_template.update': 'Alterou um template de workflow',
  'workflow_template.version_publish': 'Publicou versão de template',
  'category.workflow_update': 'Alterou o workflow de uma categoria',
  'category.cluster_radius_update': 'Alterou o raio de duplicidade de uma categoria',
  'category.questions_update': 'Alterou as perguntas de uma categoria',
  'occurrence.transition': 'Executou transição de workflow',
  'occurrence.reclassify': 'Reclassificou uma ocorrência',
  'route.create': 'Criou um roteiro',
  'route.reorder': 'Reordenou um roteiro',
  'route.remove_stop': 'Tirou uma parada do roteiro',
};

/** Catálogo copiado para a prefeitura nova (os raios são os do seed de desenvolvimento). */
export const DEFAULT_CATALOG: readonly {
  name: string;
  icon: string;
  iconGroup: IconGroup;
  clusterRadiusM: number;
  defaultDeadlineDays: number;
  department: 'Obras' | 'Meio Ambiente' | 'Serviços Públicos';
  /** Perguntas da abertura sugeridas (#11); os ids são gerados ao criar a prefeitura. */
  questions?: readonly Omit<CategoryQuestion, 'id'>[];
}[] = [
  {
    name: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    clusterRadiusM: 30,
    defaultDeadlineDays: 7,
    department: 'Obras',
    questions: BURACO_SUGGESTED_QUESTIONS,
  },
  {
    name: 'Iluminação',
    icon: 'lightbulb',
    iconGroup: 'infrastructure',
    clusterRadiusM: 25,
    defaultDeadlineDays: 7,
    department: 'Obras',
  },
  {
    name: 'Calçada',
    icon: 'footprints',
    iconGroup: 'infrastructure',
    clusterRadiusM: 20,
    defaultDeadlineDays: 7,
    department: 'Obras',
  },
  {
    name: 'Sinalização',
    icon: 'signpost',
    iconGroup: 'infrastructure',
    clusterRadiusM: 50,
    defaultDeadlineDays: 7,
    department: 'Obras',
  },
  {
    name: 'Lixo e entulho',
    icon: 'trash-2',
    iconGroup: 'environment',
    clusterRadiusM: 30,
    defaultDeadlineDays: 7,
    department: 'Meio Ambiente',
  },
  {
    name: 'Poda de árvore',
    icon: 'trees',
    iconGroup: 'environment',
    clusterRadiusM: 20,
    defaultDeadlineDays: 7,
    department: 'Meio Ambiente',
  },
  {
    name: 'Esgoto',
    icon: 'droplets',
    iconGroup: 'environment',
    clusterRadiusM: 20,
    defaultDeadlineDays: 7,
    department: 'Meio Ambiente',
  },
  {
    name: 'Animal',
    icon: 'paw-print',
    iconGroup: 'public_services',
    clusterRadiusM: 50,
    defaultDeadlineDays: 7,
    department: 'Serviços Públicos',
  },
  {
    name: 'Outro',
    icon: 'circle-ellipsis',
    iconGroup: 'public_services',
    clusterRadiusM: 20,
    defaultDeadlineDays: 7,
    department: 'Serviços Públicos',
  },
];

/**
 * Secretarias do catálogo que as categorias padrão usam: ligadas sempre que a prefeitura nova
 * copia o catálogo de categorias.
 */
export const DEFAULT_CATALOG_DEPARTMENTS: readonly (typeof DEFAULT_CATALOG)[number]['department'][] =
  [...new Set(DEFAULT_CATALOG.map((category) => category.department))];

/**
 * Referência fixa (`department_catalog.system_key`) de cada secretaria das categorias padrão: a
 * entrada pode ser renomeada no catálogo e continua sendo achada.
 */
export const DEFAULT_DEPARTMENT_SYSTEM_KEYS: Readonly<
  Record<(typeof DEFAULT_CATALOG_DEPARTMENTS)[number], string>
> = {
  Obras: 'obras',
  'Meio Ambiente': 'meio_ambiente',
  'Serviços Públicos': 'servicos_publicos',
};

/** Variação percentual arredondada; `null` sem base de comparação. */
export function formatChange(current: number, previous: number): number | null {
  if (previous === 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

const planSchema = z.enum(PLANS);
const tenantStatusSchema = z.enum(TENANT_STATUSES);
const platformRoleSchema = z.enum(PLATFORM_ROLES);
const count = z.number().int();
const avgDays = z.number().nullable();

// Leitura

export const backofficeContextSchema = z.object({
  user: z.object({ id: z.uuid(), name: z.string() }),
  platformRole: platformRoleSchema,
});
export type BackofficeContext = z.infer<typeof backofficeContextSchema>;

export const platformOverviewSchema = z.object({
  activeTenants: count,
  onboardingTenants: count,
  suspendedTenants: count,
  citizens: count,
  requestsThisMonth: count,
  requestsLastMonth: count,
  avgResolutionDays: avgDays,
});
export type PlatformOverview = z.infer<typeof platformOverviewSchema>;

export const tenantSummarySchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  state: z.string(),
  status: tenantStatusSchema,
  plan: planSchema.nullable(),
  citizenCount: count,
  openCount: count,
  avgResolutionDays: avgDays,
  lateReviewCount: count,
  staleImpedimentCount: count,
  /** Ocorrências com o prazo atual vencido, a régua do painel (A322). */
  lateCount: count,
  /** Prazo vencido mais antigo, para "a mais atrasada há N dias". */
  oldestDueAt: z.iso.datetime().nullable(),
  activeCategoryCount: count,
});
export type TenantSummary = z.infer<typeof tenantSummarySchema>;

export const tenantListResponseSchema = z.object({
  overview: platformOverviewSchema,
  items: z.array(tenantSummarySchema),
});
export type TenantListResponse = z.infer<typeof tenantListResponseSchema>;

export const municipalityOptionSchema = z.object({
  ibgeCode: z.string(),
  name: z.string(),
  state: z.string(),
  taken: z.boolean(),
});
export type MunicipalityOption = z.infer<typeof municipalityOptionSchema>;

export const municipalitySearchResponseSchema = z.object({
  items: z.array(municipalityOptionSchema),
});
export type MunicipalitySearchResponse = z.infer<typeof municipalitySearchResponseSchema>;

// Criar prefeitura

/** Termos do contrato, compartilhados pelo cadastro (P2) e pela aba Contrato (P3). */
export const contractTermsSchema = z
  .object({
    plan: planSchema,
    includedPanelUsers: z.number().int().min(1).max(INCLUDED_USERS_MAX),
    startsOn: z.iso.date(),
    endsOn: z.iso.date().nullable(),
  })
  .refine((terms) => terms.endsOn === null || terms.endsOn >= terms.startsOn, {
    message: 'O fim da vigência não pode ser antes do início.',
    path: ['endsOn'],
  });

export const tenantCreateBodySchema = z.object({
  ibgeCode: z.string().regex(/^\d{7}$/),
  displayName: z.string().trim().min(2).max(120),
  centralPhone: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .transform((value) => (value ? value : null)),
  admin: z.object({
    name: z.string().trim().min(2).max(80),
    cpf: cpfSchema,
    email: z.email().transform((value) => value.toLowerCase()),
  }),
  contract: contractTermsSchema,
  copyDefaultCatalog: z.boolean(),
  /**
   * Secretarias do catálogo ligadas na prefeitura nova. Com `copyDefaultCatalog`, a API soma as de
   * `DEFAULT_CATALOG_DEPARTMENTS`.
   */
  departmentCatalogIds: z.array(z.uuid()).max(100).default([]),
});
export type TenantCreateBody = z.infer<typeof tenantCreateBodySchema>;
/** O que o cliente envia (os campos com padrão podem faltar). */
export type TenantCreateInput = z.input<typeof tenantCreateBodySchema>;

export const tenantCreateResponseSchema = z.object({ id: z.uuid() });
export type TenantCreateResponse = z.infer<typeof tenantCreateResponseSchema>;

// Detalhe

export const tenantDetailSchema = z.object({
  id: z.uuid(),
  displayName: z.string(),
  state: z.string(),
  ibgeCode: z.string(),
  status: tenantStatusSchema,
  centralPhone: z.string().nullable(),
  contract: z
    .object({
      plan: planSchema,
      includedPanelUsers: count,
      startsOn: z.string(),
      endsOn: z.string().nullable(),
    })
    .nullable(),
  stats: z.object({
    citizenCount: count,
    openCount: count,
    staleTriageCount: count,
    /** Impedimentos parados: a mesma conta do alerta da lista de prefeituras (A287). */
    staleImpedimentCount: count,
    /** Ocorrências com o prazo atual vencido, a régua do painel (A322). */
    lateCount: count,
    oldestDueAt: z.iso.datetime().nullable(),
    awaitingReviewCount: count,
    lateReviewCount: count,
    avgResolutionDays: avgDays,
    teamCount: count,
    activeAgentCount: count,
    invitedAgentCount: count,
    managerCount: count,
    adminCount: count,
    activeCategoryCount: count,
    panelUserCount: count,
  }),
  recentStaffActions: z.array(
    z.object({ action: z.string(), staffName: z.string(), at: z.iso.datetime() }),
  ),
});
export type TenantDetail = z.infer<typeof tenantDetailSchema>;

/**
 * Corpo de `PUT /backoffice/tenants/:id/contract`. Fim antes do início e incluídos <= 0 são
 * 422 `invalid_contract` (a rota confere), não 400: por isso o schema é mais frouxo que o do cadastro.
 */
export const contractBodySchema = z.object({
  displayName: z.string().trim().min(2).max(120),
  centralPhone: z
    .string()
    .trim()
    .max(20)
    .nullable()
    .transform((value) => (value ? value : null)),
  plan: planSchema,
  startsOn: z.iso.date(),
  endsOn: z.iso.date().nullable(),
  includedPanelUsers: z.number().int().max(INCLUDED_USERS_MAX),
});
export type ContractBody = z.infer<typeof contractBodySchema>;

export const tenantStatusBodySchema = z.object({
  action: z.enum(['activate', 'suspend', 'reactivate']),
});
export type TenantStatusBody = z.infer<typeof tenantStatusBodySchema>;

// Bairros da prefeitura (carga pelo backoffice)

export const NEIGHBORHOODS_MAX_FEATURES = 2000;
/** Mesmo limite do filtro `?bairro=` do painel: nome maior não seria filtrável. */
export const NEIGHBORHOOD_NAME_MAX = 120;

const positionSchema = z
  .array(z.number())
  .min(2)
  .max(3)
  .refine(([lng, lat]) => Math.abs(lng!) <= 180 && Math.abs(lat!) <= 90);
/** Anel fechado: pelo menos 4 posições, a última igual à primeira. */
const ringSchema = z
  .array(positionSchema)
  .min(4)
  .refine((ring) => {
    const first = ring[0]!;
    const last = ring[ring.length - 1]!;
    return first[0] === last[0] && first[1] === last[1];
  });
const polygonCoordinatesSchema = z.array(ringSchema).min(1);

const neighborhoodGeometrySchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('Polygon'), coordinates: polygonCoordinatesSchema }),
  z.object({
    type: z.literal('MultiPolygon'),
    coordinates: z.array(polygonCoordinatesSchema).min(1),
  }),
]);

const neighborhoodFeatureSchema = z.object({
  type: z.literal('Feature'),
  properties: z.record(z.string(), z.unknown()).nullable().optional(),
  geometry: neighborhoodGeometrySchema,
});

/** Nome do bairro: `nome`, `name` ou `NM_BAIRRO` (nessa ordem), sem espaços nas pontas. */
export function neighborhoodFeatureName(properties: Record<string, unknown> | null | undefined) {
  for (const key of ['nome', 'name', 'NM_BAIRRO']) {
    const value = properties?.[key];
    if (typeof value === 'string' && value.trim() !== '') return value.trim();
  }
  return null;
}

/**
 * GeoJSON `FeatureCollection` de bairros: só Polygon e MultiPolygon, nome não vazio e único
 * (sem diferenciar maiúsculas) e de até 120 caracteres, de 1 a 2000 feições.
 */
export const neighborhoodsUploadSchema = z
  .object({
    type: z.literal('FeatureCollection'),
    features: z.array(neighborhoodFeatureSchema).min(1).max(NEIGHBORHOODS_MAX_FEATURES),
  })
  .superRefine((collection, ctx) => {
    const seen = new Set<string>();
    collection.features.forEach((feature, index) => {
      const name = neighborhoodFeatureName(feature.properties);
      const key = name?.toLowerCase();
      if (name === null || name.length > NEIGHBORHOOD_NAME_MAX || seen.has(key!)) {
        ctx.addIssue({ code: 'custom', path: ['features', index], message: 'invalid_name' });
        return;
      }
      seen.add(key!);
    });
  });
export type NeighborhoodsUpload = z.infer<typeof neighborhoodsUploadSchema>;

export const neighborhoodsSummarySchema = z.object({
  count: z.number().int().nonnegative(),
  source: z.enum(['ibge', 'tenant']).nullable(),
});
export type NeighborhoodsSummary = z.infer<typeof neighborhoodsSummarySchema>;

// Interesse por cidade (P5)

const commercialStatusSchema = z.enum(COMMERCIAL_STATUSES);

export const cityInterestRowSchema = z.object({
  ibgeCode: z.string(),
  name: z.string(),
  state: z.string(),
  requestCount: count,
  last30Days: count,
  firstAt: z.iso.datetime(),
  commercialStatus: commercialStatusSchema,
  isCustomer: z.boolean(),
});
export type CityInterestRow = z.infer<typeof cityInterestRowSchema>;

export const cityInterestResponseSchema = z.object({ items: z.array(cityInterestRowSchema) });
export type CityInterestResponse = z.infer<typeof cityInterestResponseSchema>;

export const leadStatusBodySchema = z.object({ status: commercialStatusSchema });
export type LeadStatusBody = z.infer<typeof leadStatusBodySchema>;

const csvDateFormat = new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo',
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

/** Aspas só quando o texto tem separador, aspas ou quebra de linha. */
function csvCell(value: string): string {
  return /[;"\r\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

/** CSV do interesse por cidade: `;`, UTF-8 com BOM, datas dd/mm/aaaa, linhas em ordem de posição. */
export function cityInterestCsv(rows: CityInterestRow[]): string {
  const header = [
    'Posição',
    'Município',
    'UF',
    'Pedidos',
    'Últimos 30 dias',
    'Primeiro pedido',
    'Situação comercial',
    'Já é cliente',
  ];
  const lines = rows.map((row, index) =>
    [
      String(index + 1),
      row.name,
      row.state,
      String(row.requestCount),
      String(row.last30Days),
      csvDateFormat.format(new Date(row.firstAt)),
      COMMERCIAL_STATUS_LABELS[row.commercialStatus],
      row.isCustomer ? 'Sim' : 'Não',
    ]
      .map(csvCell)
      .join(';'),
  );
  return `\uFEFF${[header.join(';'), ...lines].join('\r\n')}\r\n`;
}

// Equipe (P6)

export const staffMemberSchema = z.object({
  userId: z.uuid(),
  name: z.string(),
  maskedCpf: z.string(),
  email: z.string(),
  platformRole: platformRoleSchema,
  lastActiveAt: z.iso.datetime().nullable(),
});
export type StaffMember = z.infer<typeof staffMemberSchema>;

export const staffListResponseSchema = z.object({ items: z.array(staffMemberSchema) });
export type StaffListResponse = z.infer<typeof staffListResponseSchema>;

const staffNameSchema = z.string().trim().min(2).max(80);
const lowercaseEmailSchema = z.email().transform((value) => value.toLowerCase());

export const staffCreateBodySchema = z.object({
  name: staffNameSchema,
  cpf: cpfSchema,
  email: lowercaseEmailSchema,
  platformRole: platformRoleSchema,
});
export type StaffCreateBody = z.infer<typeof staffCreateBodySchema>;

export const staffCreateResponseSchema = z.object({ id: z.uuid() });
export type StaffCreateResponse = z.infer<typeof staffCreateResponseSchema>;

export const staffUpdateBodySchema = z
  .object({
    name: staffNameSchema.optional(),
    email: lowercaseEmailSchema.optional(),
    platformRole: platformRoleSchema.optional(),
  })
  .refine((body) => Object.values(body).some((value) => value !== undefined), {
    message: 'Informe ao menos um campo.',
  });
export type StaffUpdateBody = z.infer<typeof staffUpdateBodySchema>;

// Auditoria (P7)

export const AUDIT_PAGE_SIZE = 50;

export const auditQuerySchema = z.object({
  tenantId: z.uuid().optional(),
  staffUserId: z.uuid().optional(),
  from: z.iso.date().optional(),
  to: z.iso.date().optional(),
  /** `changes`: só mudanças, sem entrar e sair do suporte nem consultar cidadãos (A280). */
  kind: z.enum(['changes']).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type AuditQuery = z.infer<typeof auditQuerySchema>;

export const auditRowSchema = z.object({
  id: z.uuid(),
  at: z.iso.datetime(),
  staffName: z.string(),
  tenantId: z.uuid().nullable(),
  tenantName: z.string().nullable(),
  action: z.string(),
  targetType: z.string().nullable(),
  targetLabel: z.string(),
});
export type AuditRow = z.infer<typeof auditRowSchema>;

export const auditResponseSchema = z.object({
  items: z.array(auditRowSchema),
  total: count,
  page: count,
  pageSize: count,
});
export type AuditResponse = z.infer<typeof auditResponseSchema>;

// Cidadãos da prefeitura (P3): sem CPF e com celular e e-mail mascarados pela API.

export const CITIZEN_SITUATIONS = ['active', 'inactive', 'frozen'] as const;
export type CitizenSituation = (typeof CITIZEN_SITUATIONS)[number];

export const CITIZEN_SITUATION_LABELS: Record<CitizenSituation, string> = {
  active: 'Ativo',
  inactive: 'Inativo',
  frozen: 'Bloqueada',
};

export const citizenListQuerySchema = z.object({
  q: z.string().trim().max(120).optional(),
  situation: z.enum(CITIZEN_SITUATIONS).optional(),
  page: z.coerce.number().int().min(1).default(1),
});
export type CitizenListQuery = z.infer<typeof citizenListQuerySchema>;

export const citizenRowSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  phoneMasked: z.string().nullable(),
  emailMasked: z.string().nullable(),
  requestCount: count,
  openCount: count,
  lastRequestAt: z.iso.datetime(),
  lastActiveAt: z.iso.datetime().nullable(),
  situation: z.enum(CITIZEN_SITUATIONS),
});
export type CitizenRow = z.infer<typeof citizenRowSchema>;

export const citizenListResponseSchema = z.object({
  items: z.array(citizenRowSchema),
  total: count,
  page: count,
  pageSize: count,
});
export type CitizenListResponse = z.infer<typeof citizenListResponseSchema>;

// Conta congelada (CPF preso)

export const frozenAccountCodeBodySchema = z.object({
  cpf: cpfSchema,
  tenantId: z.uuid().nullable(),
});
export type FrozenAccountCodeBody = z.infer<typeof frozenAccountCodeBodySchema>;

export const frozenAccountCodeResponseSchema = z.object({
  challengeId: z.uuid(),
  maskedEmail: z.string(),
  retryAfterSeconds: count,
});
export type FrozenAccountCodeResponse = z.infer<typeof frozenAccountCodeResponseSchema>;

export const frozenAccountRecoverBodySchema = z.object({
  challengeId: z.uuid(),
  code: z.string().regex(/^\d{6}$/),
  email: lowercaseEmailSchema,
  tenantId: z.uuid().nullable(),
});
export type FrozenAccountRecoverBody = z.infer<typeof frozenAccountRecoverBodySchema>;

export const frozenAccountReleaseBodySchema = z.object({
  cpf: cpfSchema,
  tenantId: z.uuid().nullable(),
});
export type FrozenAccountReleaseBody = z.infer<typeof frozenAccountReleaseBodySchema>;
