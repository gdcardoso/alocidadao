import {
  ACCOUNT_STATUSES,
  COMMERCIAL_STATUSES,
  DEFAULT_CLUSTER_RADIUS_M,
  DEPARTMENT_KINDS,
  ICON_GROUPS,
  MEMBERSHIP_STATUSES,
  OCCURRENCE_STATUSES,
  PHOTO_PURPOSES,
  PHOTO_REVIEWS,
  PLATFORM_ROLES,
  REQUEST_STATUSES,
  TEAM_EVENT_KINDS,
  TENANT_ROLES,
  TENANT_STATUSES,
  WORK_ORDER_STATUSES,
  WORKFLOW_EVENT_KINDS,
  WORKFLOW_STEP_TYPES,
  WORKFLOW_TRANSITION_TRIGGERS,
  WORKFLOW_VERSION_STATUSES,
} from '@alocidadao/shared';
import type {
  AgentFieldAction,
  AnswerSnapshot,
  AppDevice,
  CategoryQuestion,
  FormDefinition,
  RequestFormSnapshot,
  RequestProblemSnapshot,
  SessionDevice,
  StepPosition,
  TeamEventActorRole,
  TransitionRequirements,
  WorkflowTemplateDefinition,
} from '@alocidadao/shared';
import { sql } from 'drizzle-orm';
import {
  boolean,
  char,
  check,
  customType,
  date,
  foreignKey,
  geometry,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  smallint,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core';

// Convenções de isolamento (ver docs/decisoes/0001-isolamento-por-prefeitura.md):
// - Toda tabela da prefeitura tem `tenant_id` e uma política RLS (migração rls).
// - Toda tabela da prefeitura expõe UNIQUE (tenant_id, id), e as referências
//   entre elas usam FK composta (tenant_id, x_id): um registro nunca aponta
//   para outro de prefeitura diferente, mesmo que o id seja conhecido.

const multiPolygon = customType<{ data: string; driverData: string }>({
  dataType: () => 'geometry(MultiPolygon, 4326)',
});

const id = () => uuid('id').primaryKey().defaultRandom();
const tenantId = () =>
  uuid('tenant_id')
    .notNull()
    .references(() => tenants.id);
const createdAt = () => timestamp('created_at', { withTimezone: true }).notNull().defaultNow();
const updatedAt = () => timestamp('updated_at', { withTimezone: true }).notNull().defaultNow();

export const tenantRole = pgEnum('tenant_role', TENANT_ROLES);
export const requestStatus = pgEnum('request_status', REQUEST_STATUSES);
export const workOrderStatus = pgEnum('work_order_status', WORK_ORDER_STATUSES);
export const occurrenceStatus = pgEnum('occurrence_status', OCCURRENCE_STATUSES);
export const photoReview = pgEnum('photo_review', PHOTO_REVIEWS);
export const photoPurpose = pgEnum('photo_purpose', PHOTO_PURPOSES);
export const iconGroup = pgEnum('icon_group', ICON_GROUPS);
export const tenantStatus = pgEnum('tenant_status', TENANT_STATUSES);
export const membershipStatus = pgEnum('membership_status', MEMBERSHIP_STATUSES);
export const accountStatus = pgEnum('account_status', ACCOUNT_STATUSES);
export const platformRole = pgEnum('platform_role', PLATFORM_ROLES);
export const commercialStatus = pgEnum('commercial_status', COMMERCIAL_STATUSES);
/** Tipo de convite por e-mail: gestão (admin e gestor), agente e equipe interna. */
export const inviteKind = pgEnum('invite_kind', ['panel', 'agent', 'staff']);
export const departmentKind = pgEnum('department_kind', DEPARTMENT_KINDS);
export const workflowVersionStatus = pgEnum('workflow_version_status', WORKFLOW_VERSION_STATUSES);
export const workflowStepType = pgEnum('workflow_step_type', WORKFLOW_STEP_TYPES);
export const workflowTransitionTrigger = pgEnum(
  'workflow_transition_trigger',
  WORKFLOW_TRANSITION_TRIGGERS,
);
export const workflowEventKind = pgEnum('workflow_event_kind', WORKFLOW_EVENT_KINDS);

// ── Tabelas globais (sem tenant_id) ────────────────────────────────────────

export const tenants = pgTable('tenants', {
  id: id(),
  name: text('name').notNull(),
  /** Nome mostrado no app e no painel. */
  displayName: text('display_name').notNull(),
  city: text('city').notNull(),
  state: char('state', { length: 2 }).notNull(),
  ibgeCode: text('ibge_code').notNull().unique(),
  boundary: multiPolygon('boundary'),
  status: tenantStatus('status').notNull().default('onboarding'),
  /** Telefone da central de atendimento da prefeitura. */
  centralPhone: text('central_phone'),
  createdAt: createdAt(),
});

export const users = pgTable(
  'users',
  {
    id: id(),
    name: text('name').notNull(),
    email: text('email'),
    /** E.164. Identifica a conta no login; o número pode ser reaproveitado por outra pessoa. */
    phone: text('phone'),
    /** Só os 11 dígitos. */
    cpf: text('cpf').unique(),
    accountStatus: accountStatus('account_status').notNull().default('active'),
    lastActiveAt: timestamp('last_active_at', { withTimezone: true }),
    /** Papel na equipe interna da plataforma; nulo para quem não é da equipe. */
    platformRole: platformRole('platform_role'),
    /** Versão dos Termos aceita no cadastro (TERMS_VERSION) e quando. */
    termsVersion: text('terms_version'),
    termsAcceptedAt: timestamp('terms_accepted_at', { withTimezone: true }),
    /** Conta excluída: fica `frozen`, com os dados pessoais apagados. */
    deletedAt: timestamp('deleted_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex('users_email_lower_idx').on(sql`lower(${t.email})`),
    // Número reaproveitado: a conta antiga é congelada e o telefone fica livre para a nova.
    uniqueIndex('users_phone_active_idx')
      .on(t.phone)
      .where(sql`${t.accountStatus} = 'active'`),
    check('users_phone_check', sql`${t.phone} ~ '^\\+[1-9][0-9]{7,14}$'`),
    check('users_cpf_check', sql`${t.cpf} ~ '^[0-9]{11}$'`),
    // Conta excluída fica sem telefone e sem CPF.
    check(
      'users_phone_or_cpf_check',
      sql`${t.phone} is not null or ${t.cpf} is not null or ${t.deletedAt} is not null`,
    ),
  ],
);

// ── Acesso: códigos, sessões e aparelhos ──────────────────────────────────
// Políticas e funções na migração auth_functions.

/**
 * Códigos enviados pelo WhatsApp ou e-mail. Guarda só o hash; app_user não lê nem grava:
 * tudo passa pelas funções auth_issue_code e auth_consume_code.
 */
export const verificationCodes = pgTable(
  'verification_codes',
  {
    /** Gerado na API: entra no hash do código. */
    id: uuid('id').primaryKey(),
    purpose: text('purpose', {
      enum: ['phone_login', 'phone_change', 'panel_login', 'account_recovery', 'account_link'],
    }).notNull(),
    /** Telefone (E.164) ou e-mail para onde o código foi. */
    target: text('target').notNull(),
    userId: uuid('user_id').references(() => users.id),
    codeHash: text('code_hash').notNull(),
    attempts: integer('attempts').notNull().default(0),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    consumedAt: timestamp('consumed_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.purpose, t.target, t.createdAt),
    check(
      'verification_codes_purpose_check',
      sql`${t.purpose} in ('phone_login', 'phone_change', 'panel_login', 'account_recovery', 'account_link')`,
    ),
  ],
);

/** Sessões do app e do painel. O banco guarda só o sha256 do token de renovação. */
export const sessions = pgTable(
  'sessions',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    audience: text('audience', { enum: ['app', 'panel'] }).notNull(),
    refreshTokenHash: text('refresh_token_hash').notNull().unique(),
    installationId: uuid('installation_id'),
    /** Aparelho (app) ou navegador (painel) no momento da entrada. Nulo nas sessões antigas. */
    device: jsonb('device').$type<SessionDevice>(),
    /** Painel: a sessão vence após esse tempo sem renovação. Nulo no app (não expira). */
    idleTimeoutSeconds: integer('idle_timeout_seconds'),
    expiresAt: timestamp('expires_at', { withTimezone: true }),
    lastUsedAt: timestamp('last_used_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.userId),
    check('sessions_audience_check', sql`${t.audience} in ('app', 'panel')`),
  ],
);

/** Aparelhos em que a conta já entrou; definem o "aparelho conhecido" no login. */
export const devices = pgTable(
  'devices',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    installationId: uuid('installation_id').notNull(),
    platform: text('platform', { enum: ['android', 'ios'] }).notNull(),
    appVersion: text('app_version').notNull(),
    /** Versão do sistema, fabricante e modelo; nulos até o primeiro acesso com o app que manda. */
    osVersion: text('os_version'),
    manufacturer: text('manufacturer'),
    model: text('model'),
    pushToken: text('push_token'),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.userId, t.installationId),
    check('devices_platform_check', sql`${t.platform} in ('android', 'ios')`),
  ],
);

// ── Tabelas da equipe interna da plataforma ────────────────────────────────
// Políticas próprias (migração platform_rls), não a tenant_isolation: o contrato e a
// auditoria têm tenant_id, mas quem escreve neles é a equipe interna, não a prefeitura.

/** Contratos da prefeitura com a plataforma. Lidos pela equipe interna; escritos só pelo admin. */
export const tenantContracts = pgTable(
  'tenant_contracts',
  {
    id: id(),
    tenantId: tenantId(),
    plan: text('plan').notNull(),
    startsOn: date('starts_on').notNull(),
    endsOn: date('ends_on'),
    includedPanelUsers: integer('included_panel_users').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    index().on(t.tenantId),
    check('tenant_contracts_ends_on_check', sql`${t.endsOn} >= ${t.startsOn}`),
    check('tenant_contracts_included_panel_users_check', sql`${t.includedPanelUsers} > 0`),
  ],
);

/**
 * O que a equipe interna fez dentro de uma prefeitura, ou no backoffice (sem prefeitura: equipe,
 * situação comercial). A prefeitura lê as suas; só inserção (UPDATE e DELETE não são concedidos
 * a app_user).
 */
export const staffAuditEvents = pgTable(
  'staff_audit_events',
  {
    id: id(),
    tenantId: uuid('tenant_id').references(() => tenants.id),
    staffUserId: uuid('staff_user_id')
      .notNull()
      .references(() => users.id),
    action: text('action').notNull(),
    targetType: text('target_type'),
    targetId: uuid('target_id'),
    details: jsonb('details'),
    createdAt: createdAt(),
  },
  // Por pessoa da equipe: a saída implícita do modo suporte procura o último evento dela.
  (t) => [index().on(t.tenantId, t.createdAt), index().on(t.staffUserId, t.createdAt)],
);

/** Cidadão de um município sem prefeitura cadastrada avisando que quer o app lá. */
export const cityInterest = pgTable(
  'city_interest',
  {
    ibgeCode: char('ibge_code', { length: 7 }).notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.ibgeCode, t.userId] }),
    check('city_interest_ibge_code_check', sql`${t.ibgeCode} ~ '^[0-9]{7}$'`),
  ],
);

/** Situação comercial de cada município, mantida pela equipe interna. */
export const municipalityLeads = pgTable(
  'municipality_leads',
  {
    ibgeCode: char('ibge_code', { length: 7 }).primaryKey(),
    commercialStatus: commercialStatus('commercial_status').notNull().default('new'),
    updatedAt: updatedAt(),
    updatedBy: uuid('updated_by')
      .notNull()
      .references(() => users.id),
  },
  (t) => [check('municipality_leads_ibge_code_check', sql`${t.ibgeCode} ~ '^[0-9]{7}$'`)],
);

/**
 * Limites dos municípios do IBGE (dado público, leitura livre). Diz em que cidade o cidadão
 * está mesmo onde não há prefeitura cliente. Carregada pelo dono do banco
 * (`pnpm db:import:municipalities`); app_user só lê.
 */
export const municipalities = pgTable(
  'municipalities',
  {
    ibgeCode: char('ibge_code', { length: 7 }).primaryKey(),
    name: text('name').notNull(),
    state: char('state', { length: 2 }).notNull(),
    boundary: multiPolygon('boundary').notNull(),
  },
  (t) => [
    index('municipalities_boundary_idx').using('gist', t.boundary),
    check('municipalities_ibge_code_check', sql`${t.ibgeCode} ~ '^[0-9]{7}$'`),
  ],
);

/**
 * Bairros da malha do IBGE (dado público, leitura livre). `code` (CD_BAIRRO) identifica o bairro
 * e torna a importação repetível. Carregada pelo dono do banco (`pnpm db:import:neighborhoods`).
 */
export const ibgeNeighborhoods = pgTable(
  'ibge_neighborhoods',
  {
    id: id(),
    ibgeCode: text('ibge_code').notNull(),
    code: text('code').notNull().unique(),
    name: text('name').notNull(),
    boundary: multiPolygon('boundary').notNull(),
  },
  (t) => [
    index('ibge_neighborhoods_boundary_idx').using('gist', t.boundary),
    index('ibge_neighborhoods_ibge_code_idx').on(t.ibgeCode),
    check('ibge_neighborhoods_ibge_code_check', sql`${t.ibgeCode} ~ '^[0-9]{7}$'`),
  ],
);

/** Workflows-modelo globais do catálogo da plataforma (sem tenant_id). */
export const workflowTemplates = pgTable('workflow_templates', {
  id: id(),
  name: text('name').notNull().unique(),
  description: text('description'),
  suggestedCategory: text('suggested_category'),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Versões imutáveis de um workflow-modelo; postos referenciados por papel em `definition`. */
export const workflowTemplateVersions = pgTable(
  'workflow_template_versions',
  {
    id: id(),
    templateId: uuid('template_id')
      .notNull()
      .references(() => workflowTemplates.id, { onDelete: 'cascade' }),
    versionNumber: integer('version_number').notNull(),
    definition: jsonb('definition').$type<WorkflowTemplateDefinition>().notNull(),
    publishedBy: uuid('published_by').references(() => users.id),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.templateId, t.versionNumber)],
);

// ── Tabelas da prefeitura ──────────────────────────────────────────────────

export const memberships = pgTable(
  'memberships',
  {
    id: id(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    role: tenantRole('role').notNull(),
    status: membershipStatus('status').notNull().default('active'),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.tenantId, t.userId, t.role), index().on(t.userId)],
);

/**
 * Catálogo global de secretarias (#20): igual para todas as prefeituras; a equipe Alô Cidadão lê,
 * só o Admin da plataforma escreve. `name_key` (gerada) compara nomes sem maiúsculas, acentos e
 * espaços extras. Renomear propaga para `departments.name` por gatilho (migração 0058).
 */
export const departmentCatalog = pgTable('department_catalog', {
  id: id(),
  name: text('name').notNull(),
  nameKey: text('name_key')
    .notNull()
    .generatedAlwaysAs(sql`department_name_key(name)`),
  description: text('description'),
  active: boolean('active').notNull().default(true),
  /** `base` (lista inicial), `migration` (secretaria que já existia) ou `created` (pela equipe). */
  origin: text('origin').$type<'base' | 'migration' | 'created'>().notNull(),
  /** Referência fixa das entradas usadas pelas categorias padrão (`obras`, …); o nome pode mudar. */
  systemKey: text('system_key'),
  createdAt: createdAt(),
});

export const departments = pgTable(
  'departments',
  {
    id: id(),
    tenantId: tenantId(),
    /** Cópia do nome do catálogo nas regulares (gatilho); só a central tem nome próprio. */
    name: text('name').notNull(),
    /** `central` identifica a secretaria central da prefeitura (gabinete/ouvidoria). */
    kind: departmentKind('kind').notNull().default('regular'),
    /** Ligada na prefeitura. Desligar = `false`; o que já aponta para ela continua. */
    active: boolean('active').notNull().default(true),
    description: text('description'),
    /**
     * Entrada do catálogo; obrigatória nas regulares, nula na central. Inserir uma regular sem ela
     * acha ou cria a entrada pelo nome (gatilho `departments_sync_catalog`).
     */
    catalogId: uuid('catalog_id').references(() => departmentCatalog.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.name),
    unique('departments_tenant_catalog_key').on(t.tenantId, t.catalogId),
    index('departments_catalog_id_idx').on(t.catalogId),
    uniqueIndex('departments_one_central_per_tenant_idx')
      .on(t.tenantId)
      .where(sql`${t.kind} = 'central'`),
  ],
);

/** Workflows configuráveis da prefeitura; escrita exclusiva de `platform_admin`. */
export const workflows = pgTable(
  'workflows',
  {
    id: id(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    description: text('description'),
    /** Workflow padrão da prefeitura, usado por categorias sem workflow explícito. */
    isDefault: boolean('is_default').notNull().default(false),
    sourceTemplateVersionId: uuid('source_template_version_id').references(
      () => workflowTemplateVersions.id,
    ),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.name),
    uniqueIndex('workflows_one_default_per_tenant_idx')
      .on(t.tenantId)
      .where(sql`${t.isDefault} = true`),
  ],
);

/** Versões de um workflow: no máximo um `draft` e uma `published` por workflow. */
export const workflowVersions = pgTable(
  'workflow_versions',
  {
    id: id(),
    tenantId: tenantId(),
    workflowId: uuid('workflow_id').notNull(),
    versionNumber: integer('version_number').notNull(),
    status: workflowVersionStatus('status').notNull().default('draft'),
    publishedBy: uuid('published_by').references(() => users.id),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.workflowId, t.versionNumber),
    foreignKey({
      columns: [t.tenantId, t.workflowId],
      foreignColumns: [workflows.tenantId, workflows.id],
    }),
    uniqueIndex('workflow_versions_one_draft_idx')
      .on(t.tenantId, t.workflowId)
      .where(sql`${t.status} = 'draft'`),
    uniqueIndex('workflow_versions_one_published_idx')
      .on(t.tenantId, t.workflowId)
      .where(sql`${t.status} = 'published'`),
  ],
);

/** Etapas de uma versão de workflow; imutáveis depois da publicação (guarda por trigger). */
export const workflowSteps = pgTable(
  'workflow_steps',
  {
    id: id(),
    tenantId: tenantId(),
    versionId: uuid('version_id').notNull(),
    key: text('key').notNull(),
    name: text('name').notNull(),
    stepType: workflowStepType('step_type').notNull(),
    departmentId: uuid('department_id'),
    /** Somente no workflow padrão: resolve o posto a partir de `categories.department_id`. */
    useCategoryDepartment: boolean('use_category_department').notNull().default(false),
    publicStatus: requestStatus('public_status').notNull(),
    slaDays: integer('sla_days'),
    isInitial: boolean('is_initial').notNull().default(false),
    visibleToCitizen: boolean('visible_to_citizen').notNull().default(false),
    position: jsonb('position').$type<StepPosition>(),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.versionId, t.key),
    foreignKey({
      columns: [t.tenantId, t.versionId],
      foreignColumns: [workflowVersions.tenantId, workflowVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.tenantId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    index().on(t.tenantId, t.versionId),
    index().on(t.tenantId, t.departmentId),
    check('workflow_steps_sla_days_check', sql`${t.slaDays} is null or ${t.slaDays} > 0`),
    check(
      'workflow_steps_station_type_check',
      sql`${t.stepType} not in ('citizen', 'final') or (${t.departmentId} is null and not ${t.useCategoryDepartment})`,
    ),
  ],
);

/** Transições de saída entre etapas de uma versão; imutáveis depois da publicação. */
export const workflowTransitions = pgTable(
  'workflow_transitions',
  {
    id: id(),
    tenantId: tenantId(),
    versionId: uuid('version_id').notNull(),
    fromStepId: uuid('from_step_id').notNull(),
    toStepId: uuid('to_step_id').notNull(),
    key: text('key').notNull(),
    label: text('label').notNull(),
    trigger: workflowTransitionTrigger('trigger').notNull().default('manual'),
    allowedActors: text('allowed_actors').array().notNull(),
    requirements: jsonb('requirements')
      .$type<TransitionRequirements>()
      .notNull()
      .default({ comment: false, reason: false, photo: false, team: false, dueDate: false }),
    visibleToCitizen: boolean('visible_to_citizen').notNull().default(false),
    autoAfterDays: integer('auto_after_days'),
    sortOrder: integer('sort_order').notNull().default(0),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.versionId, t.fromStepId, t.key),
    foreignKey({
      columns: [t.tenantId, t.versionId],
      foreignColumns: [workflowVersions.tenantId, workflowVersions.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.tenantId, t.fromStepId],
      foreignColumns: [workflowSteps.tenantId, workflowSteps.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.tenantId, t.toStepId],
      foreignColumns: [workflowSteps.tenantId, workflowSteps.id],
    }).onDelete('cascade'),
    index().on(t.tenantId, t.versionId, t.fromStepId),
    check(
      'workflow_transitions_auto_after_days_check',
      sql`${t.autoAfterDays} is null or ${t.autoAfterDays} > 0`,
    ),
  ],
);

export const departmentManagers = pgTable(
  'department_managers',
  {
    tenantId: tenantId(),
    departmentId: uuid('department_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.departmentId, t.userId] }),
    foreignKey({
      columns: [t.tenantId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
  ],
);

export const teams = pgTable(
  'teams',
  {
    id: id(),
    tenantId: tenantId(),
    departmentId: uuid('department_id').notNull(),
    name: text('name').notNull(),
    /** Base da equipe: a W2 mostra a distância até o ponto e sugere a mais próxima. */
    baseAddress: text('base_address'),
    baseLocation: geometry('base_location', { type: 'point', mode: 'xy', srid: 4326 }),
    /** Desativada (#23): sai da atribuição e não conta para desligar a secretaria (0060). */
    active: boolean('active').notNull().default(true),
    deactivatedAt: timestamp('deactivated_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    // Nome único na prefeitura, sem diferenciar maiúsculas (W6: "team_name_taken"). Vale também
    // para as desativadas: o nome continua ocupado.
    uniqueIndex('teams_tenant_name_idx').on(t.tenantId, sql`lower(${t.name})`),
    foreignKey({
      columns: [t.tenantId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    check(
      'teams_deactivated_at_check',
      sql`(${t.active} AND ${t.deactivatedAt} IS NULL) OR (NOT ${t.active} AND ${t.deactivatedAt} IS NOT NULL)`,
    ),
  ],
);

export const teamEventKind = pgEnum('team_event_kind', TEAM_EVENT_KINDS);

/**
 * Trilha da equipe (#23, 0060): troca de secretaria, desativação e reativação, de qualquer ator.
 * Só inserção para app_user. Secretarias preenchidas só quando houve troca.
 */
export const teamEvents = pgTable(
  'team_events',
  {
    id: id(),
    tenantId: tenantId(),
    teamId: uuid('team_id').notNull(),
    kind: teamEventKind('kind').notNull(),
    fromDepartmentId: uuid('from_department_id'),
    toDepartmentId: uuid('to_department_id'),
    actorUserId: uuid('actor_user_id')
      .notNull()
      .references(() => users.id),
    /** `tenant_admin`, `manager` ou `staff` (CHECK no banco). */
    actorRole: text('actor_role').$type<TeamEventActorRole>().notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      name: 'team_events_team_fk',
      columns: [t.tenantId, t.teamId],
      foreignColumns: [teams.tenantId, teams.id],
    }),
    foreignKey({
      name: 'team_events_from_department_fk',
      columns: [t.tenantId, t.fromDepartmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    foreignKey({
      name: 'team_events_to_department_fk',
      columns: [t.tenantId, t.toDepartmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    index('team_events_tenant_team_created_idx').on(t.tenantId, t.teamId, t.createdAt.desc()),
  ],
);

export const teamMembers = pgTable(
  'team_members',
  {
    tenantId: tenantId(),
    teamId: uuid('team_id').notNull(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
  },
  (t) => [
    primaryKey({ columns: [t.teamId, t.userId] }),
    foreignKey({ columns: [t.tenantId, t.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    // Busca das equipes de uma pessoa (um agente pode estar em várias da prefeitura, 0055).
    index('team_members_tenant_user_idx').on(t.tenantId, t.userId),
  ],
);

/**
 * Catálogo global de atividades (migração 0072, ver tasks/prd-catalogo-atividades): igual para
 * todas as prefeituras; todo usuário autenticado lê, só o Admin da plataforma grava. Excluir é
 * desativar (`active = false`). `name_key` (gerada) compara nomes sem maiúsculas, acentos e espaços.
 */
export const activityGroups = pgTable('activity_groups', {
  id: id(),
  name: text('name').notNull(),
  nameKey: text('name_key')
    .notNull()
    .generatedAlwaysAs(sql`department_name_key(name)`),
  /** Cor dos ícones das atividades da categoria interna. */
  iconGroup: iconGroup('icon_group').notNull().default('infrastructure'),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Problemas específicos: as opções do select obrigatório da abertura. */
export const problems = pgTable('problems', {
  id: id(),
  name: text('name').notNull(),
  nameKey: text('name_key')
    .notNull()
    .generatedAlwaysAs(sql`department_name_key(name)`),
  /** Escolher o problema marca a solicitação com risco (vale em todas as atividades). */
  risk: boolean('risk').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Formulários: o que a abertura pede. O documento é validado pela API (`formDefinitionSchema`). */
export const forms = pgTable('forms', {
  id: id(),
  name: text('name').notNull(),
  nameKey: text('name_key')
    .notNull()
    .generatedAlwaysAs(sql`department_name_key(name)`),
  definition: jsonb('definition').$type<FormDefinition>().notNull(),
  /** O Formulário padrão: um só, sempre ativo, usado pela atividade sem formulário. */
  isDefault: boolean('is_default').notNull().default(false),
  active: boolean('active').notNull().default(true),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/** Atividades: o que o cidadão escolhe no app. A liberação por prefeitura é `categories`. */
export const activities = pgTable(
  'activities',
  {
    id: id(),
    name: text('name').notNull(),
    nameKey: text('name_key')
      .notNull()
      .generatedAlwaysAs(sql`department_name_key(name)`),
    icon: text('icon').notNull().default('circle-ellipsis'),
    iconGroup: iconGroup('icon_group').notNull().default('infrastructure'),
    /** Categoria interna; nula só na atividade criada a partir de uma categoria antiga. */
    groupId: uuid('group_id').references(() => activityGroups.id),
    zoneUrban: boolean('zone_urban').notNull().default(true),
    zoneRural: boolean('zone_rural').notNull().default(false),
    allowOther: boolean('allow_other').notNull().default(true),
    /** Nulo usa o Formulário padrão. */
    formId: uuid('form_id').references(() => forms.id),
    /** 0 desliga a verificação de duplicidade. */
    clusterRadiusM: integer('cluster_radius_m').notNull().default(30),
    mode: text('mode').$type<'request' | 'link_only'>().notNull().default('request'),
    origin: text('origin').$type<'base' | 'created'>().notNull().default('created'),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    check('activities_zone_check', sql`${t.zoneUrban} OR ${t.zoneRural}`),
    check('activities_cluster_radius_m_check', sql`${t.clusterRadiusM} between 0 and 1000`),
  ],
);

/** Problemas de cada atividade, em ordem (um problema serve a várias atividades). */
export const activityProblems = pgTable(
  'activity_problems',
  {
    activityId: uuid('activity_id')
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    problemId: uuid('problem_id')
      .notNull()
      .references(() => problems.id),
    position: integer('position').notNull(),
  },
  (t) => [primaryKey({ columns: [t.activityId, t.problemId] })],
);

/**
 * Liberação de uma atividade do catálogo para a prefeitura (migração 0072): o que é próprio da
 * cidade (secretaria, workflow, prazo, links). `name`, `icon`, `iconGroup` e `clusterRadiusM` são
 * cópia da atividade, mantida por gatilho; a tabela guarda o nome antigo "categories" para não
 * mexer nas referências de ocorrências e solicitações.
 */
export const categories = pgTable(
  'categories',
  {
    id: id(),
    tenantId: tenantId(),
    // Opcional na inserção: sem ele, o gatilho acha (ou cria) a atividade pelo nome (0072).
    activityId: uuid('activity_id')
      .notNull()
      .default(sql`null`)
      .references(() => activities.id),
    departmentId: uuid('department_id').notNull(),
    /** Workflow vinculado pela plataforma; nulo usa o workflow padrão da prefeitura. */
    workflowId: uuid('workflow_id'),
    name: text('name').notNull(),
    icon: text('icon'),
    iconGroup: iconGroup('icon_group').notNull().default('infrastructure'),
    // Distância máxima para agrupar uma solicitação nova numa ocorrência aberta da categoria.
    clusterRadiusM: integer('cluster_radius_m').notNull().default(DEFAULT_CLUSTER_RADIUS_M),
    defaultDeadlineDays: integer('default_deadline_days').notNull().default(7),
    /** Perguntas de sim/não da abertura (#11); só o Admin da plataforma altera (trigger). */
    extraFields: jsonb('extra_fields').$type<CategoryQuestion[]>().notNull().default([]),
    /** URL de cada campo de link do formulário, só desta prefeitura (fieldId → https://…). */
    linkUrls: jsonb('link_urls').$type<Record<string, string>>().notNull().default({}),
    active: boolean('active').notNull().default(true),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.name),
    foreignKey({
      columns: [t.tenantId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.workflowId],
      foreignColumns: [workflows.tenantId, workflows.id],
    }),
    check('categories_cluster_radius_m_check', sql`${t.clusterRadiusM} between 0 and 1000`),
    unique('categories_tenant_activity_key').on(t.tenantId, t.activityId),
  ],
);

/**
 * O problema no local (o buraco, o poste): agrupa as solicitações de vários cidadãos.
 * A gestão trabalha sobre a ocorrência; cada cidadão acompanha a própria solicitação.
 */
export const occurrences = pgTable(
  'occurrences',
  {
    id: id(),
    tenantId: tenantId(),
    categoryId: uuid('category_id').notNull(),
    /** Ponto central da ocorrência. */
    location: geometry('location', { type: 'point', mode: 'xy', srid: 4326 }).notNull(),
    status: occurrenceStatus('status').notNull().default('triage'),
    mergedIntoId: uuid('merged_into_id'),
    /** Motivo da recusa, visto pelo cidadão. */
    rejectionReason: text('rejection_reason'),
    /** Bairro do ponto, calculado por gatilho a partir das camadas de bairros; nunca do endereço. */
    neighborhood: text('neighborhood'),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    index().on(t.tenantId, t.neighborhood),
    // Alvo da FK das solicitações: garante que a solicitação tem a categoria da ocorrência.
    unique().on(t.tenantId, t.id, t.categoryId),
    foreignKey({
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [categories.tenantId, categories.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.mergedIntoId],
      foreignColumns: [t.tenantId, t.id],
    }),
    index().on(t.tenantId, t.status),
    index('occurrences_location_idx').using('gist', t.location),
    // Busca por raio em metros (ST_DWithin sobre geography), usada para achar ocorrências parecidas.
    index('occurrences_location_geog_idx').using('gist', sql`(${t.location}::geography)`),
    check(
      'occurrences_merged_into_check',
      sql`(${t.status} = 'merged') = (${t.mergedIntoId} is not null) and ${t.mergedIntoId} <> ${t.id}`,
    ),
  ],
);

/**
 * Bairros próprios da prefeitura: quando existem, valem no lugar da malha do IBGE. Só a equipe
 * (admin) grava, pelas funções `replace_tenant_neighborhoods` e `clear_tenant_neighborhoods`.
 */
export const tenantNeighborhoods = pgTable(
  'tenant_neighborhoods',
  {
    id: id(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    boundary: multiPolygon('boundary').notNull(),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.name),
    index('tenant_neighborhoods_boundary_idx').using('gist', t.boundary),
  ],
);

/**
 * Par de ocorrências que o gestor marcou como "é outro problema": a sugestão de junção não volta
 * para nenhum dos dois lados. O par fica ordenado (menor id, maior id) para valer uma vez só.
 */
export const occurrenceSeparations = pgTable(
  'occurrence_separations',
  {
    tenantId: tenantId(),
    occurrenceAId: uuid('occurrence_a_id').notNull(),
    occurrenceBId: uuid('occurrence_b_id').notNull(),
    createdBy: uuid('created_by').references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    primaryKey({ columns: [t.occurrenceAId, t.occurrenceBId] }),
    foreignKey({
      columns: [t.tenantId, t.occurrenceAId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.occurrenceBId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }),
    check('occurrence_separations_order_check', sql`${t.occurrenceAId} < ${t.occurrenceBId}`),
  ],
);

/** Contador do protocolo sequencial por prefeitura e ano (usado por next_request_protocol()). */
export const requestCounters = pgTable(
  'request_counters',
  {
    tenantId: tenantId(),
    year: integer('year').notNull(),
    lastValue: integer('last_value').notNull(),
  },
  (t) => [primaryKey({ columns: [t.tenantId, t.year] })],
);

export const requests = pgTable(
  'requests',
  {
    id: id(),
    tenantId: tenantId(),
    protocol: text('protocol')
      .notNull()
      .default(sql`next_request_protocol()`),
    citizenId: uuid('citizen_id')
      .notNull()
      .references(() => users.id),
    categoryId: uuid('category_id').notNull(),
    occurrenceId: uuid('occurrence_id').notNull(),
    status: requestStatus('status').notNull().default('open'),
    description: text('description').notNull(),
    /** Local do relato, ajustado pelo cidadão (no máximo 200 m do GPS, ver MAX_LOCATION_ADJUST_M). */
    location: geometry('location', { type: 'point', mode: 'xy', srid: 4326 }).notNull(),
    /** Posição do GPS do aparelho no momento do relato. */
    gpsLocation: geometry('gps_location', { type: 'point', mode: 'xy', srid: 4326 }).notNull(),
    address: text('address'),
    /** Aparelho que enviou a solicitação; nunca muda depois. Nulo no app antigo. */
    device: jsonb('device').$type<AppDevice>(),
    /** Problema específico escolhido; nulo com "Outro" (`problemOther`). */
    problemId: uuid('problem_id').references(() => problems.id),
    problemOther: boolean('problem_other').notNull().default(false),
    /** O cidadão pediu anonimato: painel e app do agente não o identificam (RF-32). */
    anonymous: boolean('anonymous').notNull().default(false),
    /**
     * Cópia da abertura como era naquele momento: `answers` (perguntas de sim/não antigas, #11),
     * `problem` e `form` (catálogo de atividades, RF-20).
     */
    extra: jsonb('extra')
      .$type<{
        answers?: AnswerSnapshot[] | null;
        problem?: RequestProblemSnapshot;
        form?: RequestFormSnapshot;
      }>()
      .notNull()
      .default({}),
    /** Risco: pergunta antiga, problema ou resposta do formulário (coluna gerada, 0072). */
    hasRisk: boolean('has_risk')
      .notNull()
      .generatedAlwaysAs(
        sql`coalesce(jsonb_path_exists(extra, '$.answers[*] ? (@.risk == true && @.answer == true)'), false) OR coalesce(jsonb_path_exists(extra, '$.problem ? (@.risk == true)'), false) OR coalesce(jsonb_path_exists(extra, '$.form.values.* ? (@.triggersRisk == true)'), false)`,
      ),
    dueAt: timestamp('due_at', { withTimezone: true }),
    statusChangedAt: timestamp('status_changed_at', { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    unique().on(t.tenantId, t.protocol),
    // A categoria da solicitação é sempre a da ocorrência: reclassificar a ocorrência
    // leva as solicitações junto (ON UPDATE CASCADE).
    foreignKey({
      columns: [t.tenantId, t.occurrenceId, t.categoryId],
      foreignColumns: [occurrences.tenantId, occurrences.id, occurrences.categoryId],
    }).onUpdate('cascade'),
    foreignKey({
      columns: [t.tenantId, t.categoryId],
      foreignColumns: [categories.tenantId, categories.id],
    }),
    index().on(t.tenantId, t.status),
    index().on(t.citizenId),
    index('requests_location_idx').using('gist', t.location),
    index().on(t.occurrenceId),
    // Candidatas da confirmação automática (auto_confirm_requests).
    index('requests_awaiting_confirmation_idx')
      .on(t.statusChangedAt)
      .where(sql`${t.status} = 'awaiting_confirmation'`),
    // Ocorrências com alguma solicitação de risco (selo "Risco" do painel).
    index('requests_has_risk_index')
      .on(t.occurrenceId)
      .where(sql`${t.hasRisk}`),
    // O shared recusa ajuste acima de 200 m (haversine); a trava do banco tem folga de 5 m
    // para não recusar o que o shared aceitou por diferença de cálculo.
    check(
      'requests_location_adjust_check',
      sql`ST_DWithin(${t.location}::geography, ${t.gpsLocation}::geography, 205)`,
    ),
  ],
);

/**
 * Roteiro (#13): relatos próximos atribuídos de uma vez à mesma equipe, em ordem de visita. As paradas
 * são as próprias atividades (`work_orders.route_id`); o andamento é derivado do status delas.
 * Só leitura e inserção para app_user (o nome não muda e o roteiro não é apagado).
 */
export const routes = pgTable(
  'routes',
  {
    id: id(),
    tenantId: tenantId(),
    name: text('name').notNull(),
    /** Secretaria da execução: quem vê o roteiro (além de quem criou). */
    departmentId: uuid('department_id').notNull(),
    teamId: uuid('team_id').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    instructions: text('instructions'),
    createdBy: uuid('created_by')
      .notNull()
      .references(() => users.id),
    createdAt: createdAt(),
  },
  (t) => [
    unique('routes_tenant_id_id_unique').on(t.tenantId, t.id),
    foreignKey({
      name: 'routes_department_fk',
      columns: [t.tenantId, t.departmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    foreignKey({
      name: 'routes_team_fk',
      columns: [t.tenantId, t.teamId],
      foreignColumns: [teams.tenantId, teams.id],
    }),
    check('routes_name_check', sql`length(btrim(${t.name})) BETWEEN 1 AND 80`),
    index('routes_tenant_department_created_idx').on(
      t.tenantId,
      t.departmentId,
      t.createdAt.desc(),
    ),
  ],
);

export const workOrders = pgTable(
  'work_orders',
  {
    id: id(),
    tenantId: tenantId(),
    occurrenceId: uuid('occurrence_id').notNull(),
    teamId: uuid('team_id').notNull(),
    status: workOrderStatus('status').notNull().default('assigned'),
    dueAt: timestamp('due_at', { withTimezone: true }),
    /** Orientações do gestor para a equipe. */
    managerInstructions: text('manager_instructions'),
    /** Relato original do agente ao concluir; não é mostrado ao cidadão. */
    agentNote: text('agent_note'),
    /** Texto revisado pelo gestor e publicado para o cidadão. */
    publicNote: text('public_note'),
    publishedAt: timestamp('published_at', { withTimezone: true }),
    impedimentReason: text('impediment_reason'),
    completedAt: timestamp('completed_at', { withTimezone: true }),
    /** Roteiro da parada (#13); nulo na atividade avulsa. */
    routeId: uuid('route_id'),
    /** Posição de visita no roteiro, de 1 a 25 (única entre as paradas não tiradas; deferível). */
    routePosition: smallint('route_position'),
    /** Quando o gestor tirou a parada do roteiro; a atividade segue com a mesma equipe. */
    routeRemovedAt: timestamp('route_removed_at', { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    foreignKey({
      name: 'work_orders_route_fk',
      columns: [t.tenantId, t.routeId],
      foreignColumns: [routes.tenantId, routes.id],
    }),
    check(
      'work_orders_route_check',
      sql`(${t.routeId} IS NULL AND ${t.routePosition} IS NULL AND ${t.routeRemovedAt} IS NULL) OR (${t.routeId} IS NOT NULL AND ${t.routePosition} IS NOT NULL AND ${t.routePosition} BETWEEN 1 AND 25)`,
    ),
    // work_orders_route_position_excl (EXCLUDE deferível) fica só na migração 0066.
    index('work_orders_tenant_route_idx')
      .on(t.tenantId, t.routeId)
      .where(sql`${t.routeId} IS NOT NULL`),
    foreignKey({
      columns: [t.tenantId, t.occurrenceId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }),
    foreignKey({ columns: [t.tenantId, t.teamId], foreignColumns: [teams.tenantId, teams.id] }),
    // No máximo uma atividade ativa por ocorrência. Impedida conta como ativa:
    // o gestor ainda decide se reagenda ou cancela.
    uniqueIndex('work_orders_one_active_per_occurrence_idx')
      .on(t.occurrenceId)
      .where(sql`${t.status} not in ('completed', 'cancelled')`),
    index().on(t.tenantId, t.teamId, t.status),
  ],
);

/** Histórico de status: só inserção (UPDATE e DELETE são revogados de app_user). */
export const statusEvents = pgTable(
  'status_events',
  {
    id: id(),
    tenantId: tenantId(),
    occurrenceId: uuid('occurrence_id').notNull(),
    requestId: uuid('request_id'),
    workOrderId: uuid('work_order_id'),
    fromStatus: text('from_status'),
    toStatus: text('to_status').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    comment: text('comment'),
    connection: jsonb('connection'),
    /** Dados do evento além do comentário: motivos da devolução, fotos descartadas. */
    details: jsonb('details'),
    /**
     * Hora do campo das ações do agente (#22): `occurredAt` do aparelho corrigido pela diferença de
     * relógio e validado. Nula nos demais eventos; quem lê usa `coalesce(occurred_at, created_at)`.
     * `createdAt` continua sendo a chegada ao servidor.
     */
    occurredAt: timestamp('occurred_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      columns: [t.tenantId, t.occurrenceId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.requestId],
      foreignColumns: [requests.tenantId, requests.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.workOrderId],
      foreignColumns: [workOrders.tenantId, workOrders.id],
    }),
    index().on(t.requestId, t.createdAt),
    index().on(t.occurrenceId, t.createdAt),
  ],
);

/**
 * Registro de campo que chegou quando a atividade já tinha mudado (#22): cancelada, reatribuída ou
 * em status que não aceitava a ação. Não muda o status; o gestor vê na ocorrência e dispensa.
 * O app de painel só altera `dismissedAt`/`dismissedBy` (GRANT por coluna).
 */
export const fieldReports = pgTable(
  'field_reports',
  {
    id: id(),
    tenantId: tenantId(),
    occurrenceId: uuid('occurrence_id').notNull(),
    workOrderId: uuid('work_order_id').notNull(),
    teamId: uuid('team_id').notNull(),
    agentUserId: uuid('agent_user_id')
      .notNull()
      .references(() => users.id),
    /** `start`, `complete` ou `report_impediment` (CHECK no banco). */
    action: text('action').$type<AgentFieldAction>().notNull(),
    note: text('note'),
    impedimentReason: text('impediment_reason'),
    /** Hora do campo já resolvida, como em `status_events.occurred_at`. */
    occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull(),
    /** Status da atividade quando o registro chegou. */
    workOrderStatus: workOrderStatus('work_order_status').notNull(),
    location: jsonb('location'),
    connection: jsonb('connection'),
    createdAt: createdAt(),
    dismissedAt: timestamp('dismissed_at', { withTimezone: true }),
    dismissedBy: uuid('dismissed_by').references(() => users.id),
  },
  (t) => [
    unique('field_reports_tenant_id_id_unique').on(t.tenantId, t.id),
    // Alvo da FK das fotos: foto e registro da mesma atividade.
    unique('field_reports_tenant_work_order_id_unique').on(t.tenantId, t.workOrderId, t.id),
    foreignKey({
      name: 'field_reports_occurrence_fk',
      columns: [t.tenantId, t.occurrenceId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }),
    foreignKey({
      name: 'field_reports_work_order_fk',
      columns: [t.tenantId, t.workOrderId],
      foreignColumns: [workOrders.tenantId, workOrders.id],
    }),
    foreignKey({
      name: 'field_reports_team_fk',
      columns: [t.tenantId, t.teamId],
      foreignColumns: [teams.tenantId, teams.id],
    }),
    index('field_reports_pending_idx')
      .on(t.tenantId, t.occurrenceId)
      .where(sql`${t.dismissedAt} is null`),
    index('field_reports_work_order_idx').on(t.tenantId, t.workOrderId),
    check(
      'field_reports_action_check',
      sql`${t.action} in ('start', 'complete', 'report_impediment')`,
    ),
    check(
      'field_reports_dismissed_check',
      sql`(${t.dismissedAt} is null) = (${t.dismissedBy} is null)`,
    ),
  ],
);

/**
 * Fotos de uma solicitação (enviadas pelo cidadão) ou de uma atividade (enviadas pelo agente).
 * Só as fotos da atividade passam pela revisão do gestor antes de chegar ao cidadão.
 */
export const photos = pgTable(
  'photos',
  {
    id: id(),
    tenantId: tenantId(),
    requestId: uuid('request_id'),
    workOrderId: uuid('work_order_id'),
    /** Evento de etapa da transição manual do painel que levou a foto (purpose `transition`). */
    stepEventId: uuid('step_event_id'),
    storageKey: text('storage_key').notNull().unique(),
    uploadedBy: uuid('uploaded_by')
      .notNull()
      .references(() => users.id),
    review: photoReview('review'),
    /**
     * Para que serve a foto: `report` (relato) e `contest` (contestação) são do cidadão, na
     * solicitação; `completion` (conclusão) e `impediment` (impedimento) são do agente, na atividade;
     * `transition` é do painel, no evento de etapa.
     */
    purpose: photoPurpose('purpose').notNull(),
    /** Foto de um registro de campo (#22); continua com `workOrderId`. */
    fieldReportId: uuid('field_report_id'),
    createdAt: createdAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.requestId],
      foreignColumns: [requests.tenantId, requests.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.workOrderId],
      foreignColumns: [workOrders.tenantId, workOrders.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.stepEventId],
      foreignColumns: [occurrenceStepEvents.tenantId, occurrenceStepEvents.id],
      name: 'photos_tenant_id_step_event_id_fk',
    }).onDelete('cascade'),
    index().on(t.requestId),
    index().on(t.workOrderId),
    index().on(t.stepEventId),
    check(
      'photos_owner_check',
      sql`num_nonnulls(${t.requestId}, ${t.workOrderId}, ${t.stepEventId}) = 1`,
    ),
    check(
      'photos_transition_check',
      sql`(${t.purpose}::text = 'transition') = (${t.stepEventId} is not null)`,
    ),
    check('photos_review_check', sql`(${t.workOrderId} is null) = (${t.review} is null)`),
    foreignKey({
      name: 'photos_field_report_fk',
      columns: [t.tenantId, t.workOrderId, t.fieldReportId],
      foreignColumns: [fieldReports.tenantId, fieldReports.workOrderId, fieldReports.id],
    }),
    index('photos_field_report_id_index')
      .on(t.fieldReportId)
      .where(sql`${t.fieldReportId} is not null`),
    check(
      'photos_field_report_check',
      sql`${t.fieldReportId} is null or ${t.workOrderId} is not null`,
    ),
    check(
      'photos_purpose_check',
      sql`(${t.purpose} in ('report', 'contest')) = (${t.requestId} is not null)`,
    ),
  ],
);

/**
 * Ações feitas no aparelho (possivelmente offline) e a resposta dada a cada uma.
 * O id nasce no aparelho: reenviar a mesma ação devolve a resposta guardada em vez de repetir o efeito.
 * Só inserção (UPDATE e DELETE são revogados de app_user).
 */
export const clientActions = pgTable(
  'client_actions',
  {
    id: uuid('id').primaryKey(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull(),
    targetId: uuid('target_id'),
    response: jsonb('response').notNull(),
    createdAt: createdAt(),
  },
  (t) => [unique().on(t.tenantId, t.id)],
);

/**
 * Fila de avisos (push e e-mail) criados pelo gatilho dos eventos de status.
 * Sem GRANT para app_user: só as funções SECURITY DEFINER leem e escrevem.
 */
export const notificationOutbox = pgTable(
  'notification_outbox',
  {
    id: id(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    channel: text('channel', { enum: ['push', 'email'] }).notNull(),
    kind: text('kind').notNull(),
    protocol: text('protocol').notNull(),
    requestId: uuid('request_id'),
    workOrderId: uuid('work_order_id'),
    details: jsonb('details'),
    status: text('status', { enum: ['pending', 'sent', 'failed', 'skipped'] })
      .notNull()
      .default('pending'),
    attempts: integer('attempts').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    lastError: text('last_error'),
    createdAt: createdAt(),
    sentAt: timestamp('sent_at', { withTimezone: true }),
  },
  (t) => [
    foreignKey({
      columns: [t.tenantId, t.requestId],
      foreignColumns: [requests.tenantId, requests.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.workOrderId],
      foreignColumns: [workOrders.tenantId, workOrders.id],
    }),
    check('notification_outbox_channel_check', sql`${t.channel} in ('push', 'email')`),
    check(
      'notification_outbox_status_check',
      sql`${t.status} in ('pending', 'sent', 'failed', 'skipped')`,
    ),
    index('notification_outbox_pending_idx')
      .on(t.nextAttemptAt)
      .where(sql`${t.status} = 'pending'`),
  ],
);

/** Avisos do sino do painel: cada pessoa vê só os seus, na prefeitura atual. */
export const panelNotifications = pgTable(
  'panel_notifications',
  {
    id: id(),
    tenantId: tenantId(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    kind: text('kind').notNull(),
    protocol: text('protocol').notNull(),
    occurrenceId: uuid('occurrence_id').notNull(),
    workOrderId: uuid('work_order_id'),
    details: jsonb('details'),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    foreignKey({
      columns: [t.tenantId, t.occurrenceId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.workOrderId],
      foreignColumns: [workOrders.tenantId, workOrders.id],
    }),
    index('panel_notifications_user_idx').on(t.userId, t.tenantId, t.createdAt.desc()),
    index('panel_notifications_utility_reminder_idx')
      .on(t.tenantId, t.occurrenceId, t.createdAt)
      .where(sql`kind = 'utility_pending_reminder'`),
  ],
);

/**
 * Cada envio de convite por e-mail. Serve para achar o agente que ainda não recebeu (nenhuma linha
 * `agent` no par pessoa/prefeitura) e para o limite de reenvio. `tenant_id` nulo só no convite da
 * equipe interna. Sem GRANT para app_user: só as funções SECURITY DEFINER leem e escrevem.
 */
export const inviteDeliveries = pgTable(
  'invite_deliveries',
  {
    id: id(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id),
    tenantId: uuid('tenant_id').references(() => tenants.id),
    kind: inviteKind('kind').notNull(),
    sentBy: uuid('sent_by').references(() => users.id),
    sentAt: timestamp('sent_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index().on(t.userId, t.tenantId, t.kind, t.sentAt.desc()),
    check('invite_deliveries_tenant_check', sql`(${t.kind} = 'staff') = (${t.tenantId} is null)`),
  ],
);

/**
 * Contato da página de apresentação (alocidadao.com.br): uma linha só (`id = 1`), criada pela
 * migração. Leitura livre (a rota pública não tem login); só o admin da plataforma altera.
 */
export const siteContact = pgTable(
  'site_contact',
  {
    id: smallint('id').primaryKey().default(1),
    /** Celular do WhatsApp em E.164. */
    whatsapp: text('whatsapp').notNull(),
    email: text('email').notNull(),
    /** Frase embaixo do WhatsApp, como "Resposta no mesmo dia". */
    responseNote: text('response_note').notNull(),
    updatedAt: updatedAt(),
    updatedBy: uuid('updated_by').references(() => users.id),
  },
  (t) => [check('site_contact_single_row_check', sql`${t.id} = 1`)],
);

/** Instância de workflow rodando sobre uma ocorrência (no máximo uma ativa por ocorrência). */
export const occurrenceWorkflows = pgTable(
  'occurrence_workflows',
  {
    id: id(),
    tenantId: tenantId(),
    occurrenceId: uuid('occurrence_id').notNull(),
    versionId: uuid('version_id').notNull(),
    currentStepId: uuid('current_step_id').notNull(),
    currentDepartmentId: uuid('current_department_id'),
    stepDueAt: timestamp('step_due_at', { withTimezone: true }),
    enteredAt: timestamp('entered_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    updatedAt: updatedAt(),
  },
  (t) => [
    unique().on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.occurrenceId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.tenantId, t.versionId],
      foreignColumns: [workflowVersions.tenantId, workflowVersions.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.currentStepId],
      foreignColumns: [workflowSteps.tenantId, workflowSteps.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.currentDepartmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    uniqueIndex('occurrence_workflows_one_active_idx')
      .on(t.tenantId, t.occurrenceId)
      .where(sql`${t.closedAt} is null`),
    index('occurrence_workflows_station_queue_idx')
      .on(t.tenantId, t.currentDepartmentId, t.stepDueAt)
      .where(sql`${t.closedAt} is null`),
    index('occurrence_workflows_version_active_idx')
      .on(t.tenantId, t.versionId, t.currentStepId)
      .where(sql`${t.closedAt} is null`),
  ],
);

/** Trilha imutável (somente inserção) de etapas percorridas por uma ocorrência. */
export const occurrenceStepEvents = pgTable(
  'occurrence_step_events',
  {
    id: id(),
    tenantId: tenantId(),
    instanceId: uuid('instance_id').notNull(),
    occurrenceId: uuid('occurrence_id').notNull(),
    fromStepId: uuid('from_step_id'),
    toStepId: uuid('to_step_id'),
    fromDepartmentId: uuid('from_department_id'),
    toDepartmentId: uuid('to_department_id'),
    transitionId: uuid('transition_id'),
    transitionKey: text('transition_key'),
    eventKind: workflowEventKind('event_kind').notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id),
    comment: text('comment'),
    visibleToCitizen: boolean('visible_to_citizen').notNull().default(false),
    details: jsonb('details'),
    createdAt: createdAt(),
  },
  (t) => [
    unique('occurrence_step_events_tenant_id_id_unique').on(t.tenantId, t.id),
    foreignKey({
      columns: [t.tenantId, t.instanceId],
      foreignColumns: [occurrenceWorkflows.tenantId, occurrenceWorkflows.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.tenantId, t.occurrenceId],
      foreignColumns: [occurrences.tenantId, occurrences.id],
    }).onDelete('cascade'),
    foreignKey({
      columns: [t.tenantId, t.fromStepId],
      foreignColumns: [workflowSteps.tenantId, workflowSteps.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.toStepId],
      foreignColumns: [workflowSteps.tenantId, workflowSteps.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.fromDepartmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.toDepartmentId],
      foreignColumns: [departments.tenantId, departments.id],
    }),
    foreignKey({
      columns: [t.tenantId, t.transitionId],
      foreignColumns: [workflowTransitions.tenantId, workflowTransitions.id],
    }),
    index('occurrence_step_events_occurrence_idx').on(t.tenantId, t.occurrenceId, t.createdAt),
    index('occurrence_step_events_instance_idx').on(t.tenantId, t.instanceId, t.createdAt),
  ],
);
