import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import {
  activitiesResponseSchema,
  activityCatalogRefusalSchema,
  activityCreateBodySchema,
  activityGroupCreateBodySchema,
  activityGroupSchema,
  activityGroupsResponseSchema,
  activityGroupUpdateBodySchema,
  activitySchema,
  activityUpdateBodySchema,
  activityZones,
  apiErrorSchema,
  catalogListQuerySchema,
  catalogNameKey,
  formCreateBodySchema,
  formDetailSchema,
  formsResponseSchema,
  formUpdateBodySchema,
  linkFieldIds,
  problemCreateBodySchema,
  problemSchema,
  problemsResponseSchema,
  problemUpdateBodySchema,
  type Activity,
  type ActivityCatalogRefusal,
  type ActivityGroup,
  type FormDefinition,
  type FormDetail,
  type IconGroup,
  type Problem,
  type StaffAuditAction,
} from '@alocidadao/shared';
import { and, eq, inArray, sql } from 'drizzle-orm';
import type { FastifyInstance, FastifyReply, preHandlerHookHandler } from 'fastify';
import type { ZodTypeProvider } from 'fastify-type-provider-zod';
import { z } from 'zod';
import {
  ACTIVITY_GROUP_NAME_CONSTRAINT,
  ACTIVITY_NAME_CONSTRAINT,
  FORM_NAME_CONSTRAINT,
  PROBLEM_NAME_CONSTRAINT,
  isUniqueViolation,
  violatedConstraint,
} from '../db-errors.js';
import { Refusal } from '../panel/actions.js';
import { insertStaffAudit } from '../panel/audit.js';
import { requirePlatformStaff } from './staff.js';

// Catálogo global de atividades (tasks/prd-catalogo-atividades, RF-01 a RF-21 e RF-27/28): a
// equipe Alô Cidadão lê; só o Admin da plataforma grava. Excluir é desativar (`active = false`) e
// restaurar é religar. A RLS repete a regra de escrita (migração 0072).

const { activities, activityGroups, activityProblems, forms, problems } = schema;

type Staff = { userId: string; platformRole: 'admin' | 'support' };

type CatalogRefusal = ActivityCatalogRefusal & { status: 404 | 409 | 422 };

const idParamsSchema = z.object({ id: z.uuid() });

const staffErrors = {
  400: apiErrorSchema,
  401: apiErrorSchema,
  403: apiErrorSchema,
} as const;

const writeErrors = {
  ...staffErrors,
  404: activityCatalogRefusalSchema,
  409: activityCatalogRefusalSchema,
  422: activityCatalogRefusalSchema,
} as const;

function refuse(refusal: CatalogRefusal): never {
  throw new Refusal<CatalogRefusal>(refusal);
}

/** Nome de cada restrição única → tabela, para o 409 `name_taken` dizer quem já tem o nome. */
const NAME_CONSTRAINTS = {
  [ACTIVITY_GROUP_NAME_CONSTRAINT]: activityGroups,
  [PROBLEM_NAME_CONSTRAINT]: problems,
  [FORM_NAME_CONSTRAINT]: forms,
  [ACTIVITY_NAME_CONSTRAINT]: activities,
} as const;

/** Roda a gravação e converte recusas e nomes repetidos em resposta da API. */
async function respond<T>(
  db: Database,
  staff: Staff,
  reply: FastifyReply,
  name: string | undefined,
  fn: (tx: Transaction) => Promise<T>,
  status = 200,
) {
  try {
    const result = await withContext(db, staff, fn);
    return reply.code(status).send(result);
  } catch (error) {
    if (error instanceof Refusal) {
      const { status: code, ...payload } = (error as Refusal<CatalogRefusal>).refusal;
      return reply.code(code).send(payload);
    }
    if (isUniqueViolation(error)) {
      const constraint = violatedConstraint(error) as keyof typeof NAME_CONSTRAINTS | undefined;
      const table = constraint ? NAME_CONSTRAINTS[constraint] : undefined;
      if (table && name) {
        const [existing] = await withContext(db, staff, (tx) =>
          tx
            .select({ id: table.id, active: table.active })
            .from(table)
            .where(eq(table.nameKey, sql`department_name_key(${name})`))
            .limit(1),
        );
        return reply.code(409).send({ code: 'name_taken', ...(existing ? { existing } : {}) });
      }
    }
    throw error;
  }
}

/** Auditoria do catálogo: global (sem prefeitura), com o nome para o alvo não virar "—". */
async function audit(
  tx: Transaction,
  staff: Staff,
  action: StaffAuditAction,
  targetType: 'activity' | 'problem' | 'form' | 'activity_group',
  targetId: string,
  targetName: string,
) {
  await insertStaffAudit(
    tx,
    { ...staff, tenantId: null },
    { action, targetType, targetId, details: { targetName } },
  );
}

/** Ações de auditoria de um PATCH: excluir, restaurar e/ou alterar. */
function patchActions(
  prefix: 'activity' | 'problem' | 'form' | 'activity_group',
  wasActive: boolean,
  active: boolean | undefined,
  changed: boolean,
): StaffAuditAction[] {
  const actions: StaffAuditAction[] = [];
  if (active === false && wasActive) actions.push(`${prefix}.deactivate`);
  if (active === true && !wasActive) actions.push(`${prefix}.reactivate`);
  if (changed) actions.push(`${prefix}.update`);
  return actions;
}

// ── Leituras ──

const activeFilter = (includeInactive: boolean, column: string) =>
  includeInactive ? sql`true` : sql.raw(`${column}`);

type GroupRow = {
  id: string;
  name: string;
  icon_group: IconGroup;
  active: boolean;
  activity_count: number;
};

export async function queryGroups(
  tx: Transaction,
  { includeInactive = true, id }: { includeInactive?: boolean; id?: string } = {},
): Promise<ActivityGroup[]> {
  const result = await tx.execute<GroupRow>(sql`
    SELECT g.id, g.name, g.icon_group, g.active,
      (SELECT count(*)::int FROM activities a WHERE a.group_id = g.id AND a.active) AS activity_count
    FROM activity_groups g
    WHERE ${activeFilter(includeInactive, 'g.active')}
      AND ${id ? sql`g.id = ${id}` : sql`true`}
    ORDER BY g.name_key
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    iconGroup: row.icon_group,
    active: row.active,
    activityCount: Number(row.activity_count),
  }));
}

type ProblemRow = {
  id: string;
  name: string;
  risk: boolean;
  active: boolean;
  activities: { id: string; name: string }[];
};

export async function queryProblems(
  tx: Transaction,
  { includeInactive = true, id }: { includeInactive?: boolean; id?: string } = {},
): Promise<Problem[]> {
  const result = await tx.execute<ProblemRow>(sql`
    SELECT p.id, p.name, p.risk, p.active,
      coalesce((
        SELECT json_agg(json_build_object('id', a.id, 'name', a.name) ORDER BY a.name_key)
        FROM activity_problems ap JOIN activities a ON a.id = ap.activity_id
        WHERE ap.problem_id = p.id AND a.active
      ), '[]'::json) AS activities
    FROM problems p
    WHERE ${activeFilter(includeInactive, 'p.active')}
      AND ${id ? sql`p.id = ${id}` : sql`true`}
    ORDER BY p.name_key
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    risk: row.risk,
    active: row.active,
    activities: row.activities,
  }));
}

type FormRow = {
  id: string;
  name: string;
  is_default: boolean;
  active: boolean;
  definition: FormDefinition;
  activities: { id: string; name: string }[];
};

async function queryFormRows(
  tx: Transaction,
  { includeInactive = true, id }: { includeInactive?: boolean; id?: string },
): Promise<FormDetail[]> {
  const result = await tx.execute<FormRow>(sql`
    SELECT f.id, f.name, f.is_default, f.active, f.definition,
      coalesce((
        SELECT json_agg(json_build_object('id', a.id, 'name', a.name) ORDER BY a.name_key)
        FROM activities a
        WHERE a.active AND (a.form_id = f.id OR (f.is_default AND a.form_id IS NULL))
      ), '[]'::json) AS activities
    FROM forms f
    WHERE ${activeFilter(includeInactive, 'f.active')}
      AND ${id ? sql`f.id = ${id}` : sql`true`}
    ORDER BY f.is_default DESC, f.name_key
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    isDefault: row.is_default,
    active: row.active,
    fieldCount: row.definition.fields.length,
    activityCount: row.activities.length,
    definition: row.definition,
    activities: row.activities,
  }));
}

type ActivityRow = {
  id: string;
  name: string;
  icon: string;
  icon_group: IconGroup;
  group_id: string | null;
  group_name: string | null;
  zone_urban: boolean;
  zone_rural: boolean;
  allow_other: boolean;
  form_id: string | null;
  form_name: string;
  cluster_radius_m: number;
  mode: Activity['mode'];
  origin: Activity['origin'];
  active: boolean;
  released_tenant_count: number;
  open_request_count: number;
  problems: Activity['problems'];
};

export async function queryActivities(
  tx: Transaction,
  { includeInactive = true, id }: { includeInactive?: boolean; id?: string } = {},
): Promise<Activity[]> {
  const result = await tx.execute<ActivityRow>(sql`
    SELECT a.id, a.name, a.icon, a.icon_group, a.group_id, g.name AS group_name,
      a.zone_urban, a.zone_rural, a.allow_other, a.form_id,
      coalesce(f.name, (SELECT d.name FROM forms d WHERE d.is_default)) AS form_name,
      a.cluster_radius_m, a.mode, a.origin, a.active,
      activity_tenant_count(a.id) AS released_tenant_count,
      activity_open_request_count(a.id) AS open_request_count,
      coalesce((
        SELECT json_agg(json_build_object('id', p.id, 'name', p.name, 'risk', p.risk)
          ORDER BY ap.position)
        FROM activity_problems ap JOIN problems p ON p.id = ap.problem_id
        WHERE ap.activity_id = a.id AND p.active
      ), '[]'::json) AS problems
    FROM activities a
    LEFT JOIN activity_groups g ON g.id = a.group_id
    LEFT JOIN forms f ON f.id = a.form_id
    WHERE ${activeFilter(includeInactive, 'a.active')}
      AND ${id ? sql`a.id = ${id}` : sql`true`}
    ORDER BY a.name_key
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    icon: row.icon,
    iconGroup: row.icon_group,
    groupId: row.group_id,
    groupName: row.group_name,
    zones: activityZones({ zoneUrban: row.zone_urban, zoneRural: row.zone_rural }),
    problems: row.problems,
    allowOther: row.allow_other,
    formId: row.form_id,
    formName: row.form_name,
    clusterRadiusM: row.cluster_radius_m,
    mode: row.mode,
    origin: row.origin,
    active: row.active,
    releasedTenantCount: Number(row.released_tenant_count),
    openRequestCount: Number(row.open_request_count),
  }));
}

/** Formulário que a atividade usa: o escolhido ou, sem escolha, o padrão. */
export async function effectiveForm(
  tx: Transaction,
  formId: string | null,
): Promise<{ id: string; active: boolean; definition: FormDefinition } | undefined> {
  const [row] = await tx
    .select({ id: forms.id, active: forms.active, definition: forms.definition })
    .from(forms)
    .where(formId ? eq(forms.id, formId) : eq(forms.isDefault, true))
    .limit(1);
  return row;
}

// ── Regras da atividade ──

async function checkGroup(tx: Transaction, groupId: string) {
  const [group] = await tx
    .select({ active: activityGroups.active, iconGroup: activityGroups.iconGroup })
    .from(activityGroups)
    .where(eq(activityGroups.id, groupId))
    .limit(1);
  if (!group?.active) refuse({ status: 422, code: 'group_unavailable' });
  return group;
}

async function checkForm(tx: Transaction, formId: string | null) {
  const form = await effectiveForm(tx, formId);
  if (!form?.active) refuse({ status: 422, code: 'form_unavailable' });
  return form;
}

/** "Só link" precisa de pelo menos um campo de link no formulário (RF-14). */
function checkLinkOnly(mode: Activity['mode'], definition: FormDefinition) {
  if (mode === 'link_only' && linkFieldIds(definition).length === 0) {
    refuse({ status: 422, code: 'link_only_without_links' });
  }
}

/**
 * Grava os problemas da atividade: os do catálogo na ordem pedida e os novos no fim. Sem
 * `problemIds`, os novos entram depois dos que a atividade já tem.
 */
async function saveProblems(
  tx: Transaction,
  staff: Staff,
  activityId: string,
  problemIds: string[] | undefined,
  newProblems: { name: string; risk: boolean }[],
) {
  if (problemIds === undefined && newProblems.length === 0) return;

  if (problemIds && problemIds.length > 0) {
    const found = await tx
      .select({ id: problems.id })
      .from(problems)
      .where(and(inArray(problems.id, problemIds), eq(problems.active, true)));
    if (found.length !== problemIds.length) refuse({ status: 422, code: 'problem_unavailable' });
  }

  // Nome já existente: recusa antes de gravar (o erro do banco abortaria a transação).
  for (const problem of newProblems) {
    const [existing] = await tx
      .select({ id: problems.id, active: problems.active })
      .from(problems)
      .where(eq(problems.nameKey, catalogNameKey(problem.name)))
      .limit(1);
    if (existing) {
      refuse({ status: 409, code: 'problem_name_taken', problemName: problem.name, existing });
    }
  }
  const created: string[] = [];
  for (const problem of newProblems) {
    const [row] = await tx
      .insert(problems)
      .values({ name: problem.name, risk: problem.risk })
      .returning({ id: problems.id });
    created.push(row!.id);
    await audit(tx, staff, 'problem.create', 'problem', row!.id, problem.name);
  }

  let ordered: string[];
  if (problemIds === undefined) {
    const current = await tx
      .select({ problemId: activityProblems.problemId })
      .from(activityProblems)
      .where(eq(activityProblems.activityId, activityId))
      .orderBy(activityProblems.position);
    ordered = [...current.map((row) => row.problemId), ...created];
  } else {
    ordered = [...problemIds, ...created];
  }
  await tx.delete(activityProblems).where(eq(activityProblems.activityId, activityId));
  if (ordered.length > 0) {
    await tx
      .insert(activityProblems)
      .values(ordered.map((problemId, position) => ({ activityId, problemId, position })));
  }
}

/** A atividade continua com pelo menos um problema ativo (RF-10). */
async function checkHasProblem(tx: Transaction, activityId: string) {
  const [row] = await tx
    .execute<{ n: number }>(
      sql`
    SELECT count(*)::int AS n FROM activity_problems ap JOIN problems p ON p.id = ap.problem_id
    WHERE ap.activity_id = ${activityId} AND p.active
  `,
    )
    .then((result) => result.rows);
  if (!row || Number(row.n) === 0) refuse({ status: 422, code: 'problems_required' });
}

/** Atividades ativas com o problema como único problema ativo (excluí-lo as deixaria vazias). */
async function activitiesOnlyWith(tx: Transaction, problemId: string) {
  const result = await tx.execute<{ id: string; name: string }>(sql`
    SELECT a.id, a.name FROM activities a
    JOIN activity_problems ap ON ap.activity_id = a.id AND ap.problem_id = ${problemId}
    WHERE a.active AND NOT EXISTS (
      SELECT 1 FROM activity_problems other JOIN problems p ON p.id = other.problem_id
      WHERE other.activity_id = a.id AND other.problem_id <> ${problemId} AND p.active
    )
    ORDER BY a.name_key
  `);
  return result.rows;
}

// ── Rotas ──

export function registerActivityCatalogRoutes(
  instance: FastifyInstance,
  { db, preHandler }: { db: Database; preHandler: preHandlerHookHandler },
) {
  const app = instance.withTypeProvider<ZodTypeProvider>();
  const readSchema = <T extends z.ZodType>(response: T) => ({
    preHandler,
    schema: { querystring: catalogListQuerySchema, response: { 200: response, ...staffErrors } },
  });

  // Categorias internas (RF-01).

  app.get(
    '/backoffice/catalog/groups',
    readSchema(activityGroupsResponseSchema),
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const { includeInactive } = request.query;
      const items = await withContext(db, staff, (tx) => queryGroups(tx, { includeInactive }));
      return { items };
    },
  );

  app.post(
    '/backoffice/catalog/groups',
    {
      preHandler,
      schema: {
        body: activityGroupCreateBodySchema,
        response: { 201: activityGroupSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const body = request.body;
      return respond(
        db,
        staff,
        reply,
        body.name,
        async (tx) => {
          const [row] = await tx
            .insert(activityGroups)
            .values({ name: body.name, iconGroup: body.iconGroup })
            .returning({ id: activityGroups.id });
          await audit(tx, staff, 'activity_group.create', 'activity_group', row!.id, body.name);
          return (await queryGroups(tx, { id: row!.id }))[0]!;
        },
        201,
      );
    },
  );

  app.patch(
    '/backoffice/catalog/groups/:id',
    {
      preHandler,
      schema: {
        params: idParamsSchema,
        body: activityGroupUpdateBodySchema,
        response: { 200: activityGroupSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id } = request.params;
      const body = request.body;
      return respond(db, staff, reply, body.name, async (tx) => {
        const [current] = await tx
          .select()
          .from(activityGroups)
          .where(eq(activityGroups.id, id))
          .for('update')
          .limit(1);
        if (!current) refuse({ status: 404, code: 'group_not_found' });
        // Toda atividade ativa tem categoria interna: não sai enquanto tiver alguma.
        if (body.active === false && current.active) {
          const inUse = await tx
            .select({ id: activities.id, name: activities.name })
            .from(activities)
            .where(and(eq(activities.groupId, id), eq(activities.active, true)))
            .orderBy(activities.nameKey);
          if (inUse.length > 0) {
            refuse({ status: 409, code: 'in_use', inUse: { activities: inUse } });
          }
        }
        await tx
          .update(activityGroups)
          .set({
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.iconGroup !== undefined ? { iconGroup: body.iconGroup } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          })
          .where(eq(activityGroups.id, id));
        // A cor da categoria vale para as atividades dela (e o gatilho leva às liberações).
        if (body.iconGroup !== undefined && body.iconGroup !== current.iconGroup) {
          await tx
            .update(activities)
            .set({ iconGroup: body.iconGroup })
            .where(eq(activities.groupId, id));
        }
        const changed =
          (body.name !== undefined && body.name !== current.name) ||
          (body.iconGroup !== undefined && body.iconGroup !== current.iconGroup);
        for (const action of patchActions('activity_group', current.active, body.active, changed)) {
          await audit(tx, staff, action, 'activity_group', id, body.name ?? current.name);
        }
        return (await queryGroups(tx, { id }))[0]!;
      });
    },
  );

  // Problemas específicos (RF-03 a RF-05).

  app.get(
    '/backoffice/catalog/problems',
    readSchema(problemsResponseSchema),
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const { includeInactive } = request.query;
      const items = await withContext(db, staff, (tx) => queryProblems(tx, { includeInactive }));
      return { items };
    },
  );

  app.post(
    '/backoffice/catalog/problems',
    {
      preHandler,
      schema: {
        body: problemCreateBodySchema,
        response: { 201: problemSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const body = request.body;
      return respond(
        db,
        staff,
        reply,
        body.name,
        async (tx) => {
          const [row] = await tx
            .insert(problems)
            .values({ name: body.name, risk: body.risk })
            .returning({ id: problems.id });
          await audit(tx, staff, 'problem.create', 'problem', row!.id, body.name);
          return (await queryProblems(tx, { id: row!.id }))[0]!;
        },
        201,
      );
    },
  );

  app.patch(
    '/backoffice/catalog/problems/:id',
    {
      preHandler,
      schema: {
        params: idParamsSchema,
        body: problemUpdateBodySchema,
        response: { 200: problemSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id } = request.params;
      const body = request.body;
      return respond(db, staff, reply, body.name, async (tx) => {
        const [current] = await tx
          .select()
          .from(problems)
          .where(eq(problems.id, id))
          .for('update')
          .limit(1);
        if (!current) refuse({ status: 404, code: 'problem_not_found' });
        if (body.active === false && current.active) {
          const inUse = await activitiesOnlyWith(tx, id);
          if (inUse.length > 0) {
            refuse({ status: 409, code: 'problem_last_of_activity', inUse: { activities: inUse } });
          }
        }
        await tx
          .update(problems)
          .set({
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.risk !== undefined ? { risk: body.risk } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          })
          .where(eq(problems.id, id));
        const changed =
          (body.name !== undefined && body.name !== current.name) ||
          (body.risk !== undefined && body.risk !== current.risk);
        for (const action of patchActions('problem', current.active, body.active, changed)) {
          await audit(tx, staff, action, 'problem', id, body.name ?? current.name);
        }
        return (await queryProblems(tx, { id }))[0]!;
      });
    },
  );

  // Formulários (RF-16 a RF-18).

  app.get('/backoffice/catalog/forms', readSchema(formsResponseSchema), async (request, reply) => {
    const staff = await requirePlatformStaff(db, request, reply);
    if (!staff) return reply;
    const { includeInactive } = request.query;
    const rows = await withContext(db, staff, (tx) => queryFormRows(tx, { includeInactive }));
    return {
      items: rows.map(
        ({ definition: _definition, activities: _activities, ...summary }) => summary,
      ),
    };
  });

  app.get(
    '/backoffice/catalog/forms/:id',
    {
      preHandler,
      schema: {
        params: idParamsSchema,
        response: { 200: formDetailSchema, ...staffErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const [row] = await withContext(db, staff, (tx) =>
        queryFormRows(tx, { id: request.params.id }),
      );
      if (!row) return reply.code(404).send({ code: 'form_not_found' });
      return row;
    },
  );

  app.post(
    '/backoffice/catalog/forms',
    {
      preHandler,
      schema: {
        body: formCreateBodySchema,
        response: { 201: formDetailSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const body = request.body;
      return respond(
        db,
        staff,
        reply,
        body.name,
        async (tx) => {
          const [row] = await tx
            .insert(forms)
            .values({ name: body.name, definition: body.definition })
            .returning({ id: forms.id });
          await audit(tx, staff, 'form.create', 'form', row!.id, body.name);
          return (await queryFormRows(tx, { id: row!.id }))[0]!;
        },
        201,
      );
    },
  );

  app.patch(
    '/backoffice/catalog/forms/:id',
    {
      preHandler,
      schema: {
        params: idParamsSchema,
        body: formUpdateBodySchema,
        response: { 200: formDetailSchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id } = request.params;
      const body = request.body;
      return respond(db, staff, reply, body.name, async (tx) => {
        const [current] = await tx
          .select()
          .from(forms)
          .where(eq(forms.id, id))
          .for('update')
          .limit(1);
        if (!current) refuse({ status: 404, code: 'form_not_found' });
        const users = await tx
          .select({ id: activities.id, name: activities.name, mode: activities.mode })
          .from(activities)
          .where(
            and(
              eq(activities.active, true),
              current.isDefault
                ? sql`(${activities.formId} = ${id} OR ${activities.formId} IS NULL)`
                : eq(activities.formId, id),
            ),
          )
          .orderBy(activities.nameKey);
        if (body.active === false && current.active) {
          // O Formulário padrão sempre existe (RF-16).
          if (current.isDefault) refuse({ status: 409, code: 'form_default' });
          if (users.length > 0) {
            refuse({
              status: 409,
              code: 'in_use',
              inUse: {
                activities: users.map(({ id: activityId, name }) => ({ id: activityId, name })),
              },
            });
          }
        }
        // Uma atividade "só link" não pode ficar sem nenhum campo de link.
        if (body.definition && linkFieldIds(body.definition).length === 0) {
          const linkOnly = users.filter((activity) => activity.mode === 'link_only');
          if (linkOnly.length > 0) {
            refuse({
              status: 422,
              code: 'link_only_without_links',
              inUse: {
                activities: linkOnly.map(({ id: activityId, name }) => ({ id: activityId, name })),
              },
            });
          }
        }
        await tx
          .update(forms)
          .set({
            ...(body.name !== undefined ? { name: body.name } : {}),
            ...(body.definition !== undefined ? { definition: body.definition } : {}),
            ...(body.active !== undefined ? { active: body.active } : {}),
          })
          .where(eq(forms.id, id));
        const changed =
          (body.name !== undefined && body.name !== current.name) ||
          (body.definition !== undefined &&
            JSON.stringify(body.definition) !== JSON.stringify(current.definition));
        for (const action of patchActions('form', current.active, body.active, changed)) {
          await audit(tx, staff, action, 'form', id, body.name ?? current.name);
        }
        return (await queryFormRows(tx, { id }))[0]!;
      });
    },
  );

  // Atividades (RF-07 a RF-15).

  app.get(
    '/backoffice/catalog/activities',
    readSchema(activitiesResponseSchema),
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const { includeInactive } = request.query;
      const items = await withContext(db, staff, (tx) => queryActivities(tx, { includeInactive }));
      return { items };
    },
  );

  app.get(
    '/backoffice/catalog/activities/:id',
    {
      preHandler,
      schema: {
        params: idParamsSchema,
        response: { 200: activitySchema, ...staffErrors, 404: apiErrorSchema },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply);
      if (!staff) return reply;
      const [row] = await withContext(db, staff, (tx) =>
        queryActivities(tx, { id: request.params.id }),
      );
      if (!row) return reply.code(404).send({ code: 'activity_not_found' });
      return row;
    },
  );

  app.post(
    '/backoffice/catalog/activities',
    {
      preHandler,
      schema: {
        body: activityCreateBodySchema,
        response: { 201: activitySchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const body = request.body;
      return respond(
        db,
        staff,
        reply,
        body.name,
        async (tx) => {
          const group = await checkGroup(tx, body.groupId);
          const form = await checkForm(tx, body.formId);
          checkLinkOnly(body.mode, form.definition);
          const [row] = await tx
            .insert(activities)
            .values({
              name: body.name,
              icon: body.icon,
              iconGroup: group.iconGroup,
              groupId: body.groupId,
              zoneUrban: body.zones.includes('urban'),
              zoneRural: body.zones.includes('rural'),
              allowOther: body.allowOther,
              formId: body.formId,
              clusterRadiusM: body.clusterRadiusM,
              mode: body.mode,
              origin: 'created',
            })
            .returning({ id: activities.id });
          const id = row!.id;
          await saveProblems(tx, staff, id, body.problemIds, body.newProblems);
          await checkHasProblem(tx, id);
          await audit(tx, staff, 'activity.create', 'activity', id, body.name);
          return (await queryActivities(tx, { id }))[0]!;
        },
        201,
      );
    },
  );

  app.patch(
    '/backoffice/catalog/activities/:id',
    {
      preHandler,
      schema: {
        params: idParamsSchema,
        body: activityUpdateBodySchema,
        response: { 200: activitySchema, ...writeErrors },
      },
    },
    async (request, reply) => {
      const staff = await requirePlatformStaff(db, request, reply, ['admin']);
      if (!staff) return reply;
      const { id } = request.params;
      const body = request.body;
      return respond(db, staff, reply, body.name, async (tx) => {
        const [current] = await tx
          .select()
          .from(activities)
          .where(eq(activities.id, id))
          .for('update')
          .limit(1);
        if (!current) refuse({ status: 404, code: 'activity_not_found' });

        const groupId = body.groupId ?? current.groupId;
        const formId = body.formId !== undefined ? body.formId : current.formId;
        const mode = body.mode ?? current.mode;
        const restoring = body.active === true && !current.active;
        const willBeActive = body.active ?? current.active;

        // Ao mudar ou restaurar, a categoria interna e o formulário precisam estar ativos.
        let iconGroup = current.iconGroup;
        if (groupId && (body.groupId !== undefined || restoring)) {
          iconGroup = (await checkGroup(tx, groupId)).iconGroup;
        }
        if (willBeActive && (body.formId !== undefined || body.mode !== undefined || restoring)) {
          const form = await checkForm(tx, formId);
          checkLinkOnly(mode, form.definition);
        }

        const changes = {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.icon !== undefined ? { icon: body.icon } : {}),
          ...(body.groupId !== undefined ? { groupId: body.groupId, iconGroup } : {}),
          ...(body.zones !== undefined
            ? { zoneUrban: body.zones.includes('urban'), zoneRural: body.zones.includes('rural') }
            : {}),
          ...(body.allowOther !== undefined ? { allowOther: body.allowOther } : {}),
          ...(body.formId !== undefined ? { formId: body.formId } : {}),
          ...(body.clusterRadiusM !== undefined ? { clusterRadiusM: body.clusterRadiusM } : {}),
          ...(body.mode !== undefined ? { mode: body.mode } : {}),
          ...(body.active !== undefined ? { active: body.active } : {}),
        };
        // Só a lista de problemas pode chegar sozinha: sem campo da atividade, nada a gravar nela.
        if (Object.keys(changes).length > 0) {
          await tx.update(activities).set(changes).where(eq(activities.id, id));
        }
        await saveProblems(tx, staff, id, body.problemIds, body.newProblems ?? []);
        if (willBeActive && (body.problemIds !== undefined || restoring)) {
          await checkHasProblem(tx, id);
        }

        const { active: _active, newProblems, problemIds, ...fields } = body;
        const changed =
          Object.keys(fields).length > 0 ||
          problemIds !== undefined ||
          (newProblems?.length ?? 0) > 0;
        for (const action of patchActions('activity', current.active, body.active, changed)) {
          await audit(tx, staff, action, 'activity', id, body.name ?? current.name);
        }
        return (await queryActivities(tx, { id }))[0]!;
      });
    },
  );
}
