import { geoPoint, schema, type Database, type Transaction } from '@alocidadao/db';
import type {
  AgentCreateBody,
  AgentRow,
  AgentUpdateBody,
  DepartmentRow,
  DepartmentsResponse,
  GeoPoint,
  TeamCreateBody,
  AgentTeam,
  TeamsResponse,
  TeamSummary,
  TeamUpdateBody,
} from '@alocidadao/shared';
import { ACTIVE_WORK_ORDER_STATUSES, maskEmail } from '@alocidadao/shared';
import { and, eq, sql, type SQL } from 'drizzle-orm';
import {
  isPgError,
  isUniqueViolation,
  PHONE_ACTIVE_CONSTRAINT,
  TEAM_MEMBER_CONSTRAINT,
  TEAM_NAME_CONSTRAINT,
  USER_EMAIL_CONSTRAINT,
  violatedConstraint,
} from '../db-errors.js';
import type { InviteTarget } from '../invites/send.js';
import { Refusal, run, runOrRefuse } from './actions.js';
import type { PanelIdentity } from './member.js';
import { sqlList } from './occurrences.js';

const { memberships, teamMembers, teams, tenants, users } = schema;

type TeamsError =
  | { status: 404; code: 'team_not_found' | 'agent_not_found' }
  | {
      status: 409;
      code:
        | 'team_name_taken'
        | 'agent_already_in_team'
        | 'agent_last_team'
        | 'agent_out_of_scope'
        | 'phone_change_not_allowed'
        | 'phone_in_use'
        | 'staff_account_not_allowed'
        | 'email_in_use'
        | 'email_in_other_account'
        | 'email_without_phone'
        | 'own_account_without_phone'
        | 'staff_email_not_allowed'
        | 'email_change_not_allowed'
        | 'tenant_not_active'
        | 'invite_not_allowed'
        | 'email_missing';
    }
  | { status: 409; code: 'email_mismatch'; maskedEmail: string }
  | { status: 422; code: 'department_not_eligible' | 'team_not_eligible' };

export type TeamsResult<T> = { ok: T } | { error: TeamsError };

const fail = (error: TeamsError) => ({ error }) as const;

const runTeams = <T>(db: Database, identity: PanelIdentity, fn: (tx: Transaction) => Promise<T>) =>
  runOrRefuse<TeamsError, T>(db, identity, fn);

const inScope = (identity: PanelIdentity, departmentId: string) =>
  identity.departmentIds === null || identity.departmentIds.includes(departmentId);

/** Filtro SQL do alcance sobre uma coluna `department_id` (lista vazia não vê nada). */
const scopeSql = (identity: PanelIdentity, column: SQL): SQL =>
  identity.departmentIds === null
    ? sql`true`
    : identity.departmentIds.length === 0
      ? sql`false`
      : sql`${column} IN (${sqlList(identity.departmentIds)})`;

// ── Equipes ──

type TeamRow = {
  id: string;
  name: string;
  department_id: string;
  department_name: string;
  base_address: string | null;
  base_lat: number | null;
  base_lng: number | null;
  agent_count: number;
  active_agent_count: number;
  open_work_order_count: number;
};

async function queryTeams(
  tx: Transaction,
  identity: PanelIdentity,
  teamId?: string,
): Promise<TeamSummary[]> {
  const result = await tx.execute<TeamRow>(sql`
    SELECT
      t.id, t.name, t.department_id, d.name AS department_name, t.base_address,
      ST_Y(t.base_location)::float8 AS base_lat,
      ST_X(t.base_location)::float8 AS base_lng,
      (SELECT count(*) FROM team_members tm
        JOIN memberships m ON m.tenant_id = tm.tenant_id AND m.user_id = tm.user_id
          AND m.role = 'field_agent'
        WHERE tm.team_id = t.id AND m.status IN ('active', 'invited'))::int AS agent_count,
      (SELECT count(*) FROM team_members tm
        JOIN memberships m ON m.tenant_id = tm.tenant_id AND m.user_id = tm.user_id
          AND m.role = 'field_agent'
        WHERE tm.team_id = t.id AND m.status = 'active')::int AS active_agent_count,
      (SELECT count(*) FROM work_orders w
        WHERE w.tenant_id = t.tenant_id AND w.team_id = t.id
          AND w.status IN (${sqlList(ACTIVE_WORK_ORDER_STATUSES)}))::int AS open_work_order_count
    FROM teams t
    JOIN departments d ON d.tenant_id = t.tenant_id AND d.id = t.department_id
    WHERE t.tenant_id = ${identity.tenantId}
      AND ${teamId ? sql`t.id = ${teamId}` : sql`true`}
      AND ${scopeSql(identity, sql`t.department_id`)}
    ORDER BY d.name, t.name, t.id
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    departmentId: row.department_id,
    departmentName: row.department_name,
    baseAddress: row.base_address,
    baseLocation:
      row.base_lat === null || row.base_lng === null
        ? null
        : { lat: Number(row.base_lat), lng: Number(row.base_lng) },
    agentCount: Number(row.agent_count),
    activeAgentCount: Number(row.active_agent_count),
    openWorkOrderCount: Number(row.open_work_order_count),
  }));
}

/** Equipes do alcance e quantas pessoas distintas estão ativas nelas. */
export function loadTeams(db: Database, identity: PanelIdentity): Promise<TeamsResponse> {
  return run(db, identity, async (tx) => {
    const items = await queryTeams(tx, identity);
    const active = await tx.execute<{ count: number }>(sql`
      SELECT count(DISTINCT tm.user_id)::int AS count
      FROM team_members tm
      JOIN teams t ON t.tenant_id = tm.tenant_id AND t.id = tm.team_id
      JOIN memberships m ON m.tenant_id = tm.tenant_id AND m.user_id = tm.user_id
        AND m.role = 'field_agent'
      WHERE tm.tenant_id = ${identity.tenantId}
        AND m.status = 'active'
        AND ${scopeSql(identity, sql`t.department_id`)}
    `);
    return { items, activeAgentCount: Number(active.rows[0]!.count) };
  });
}

const pointValue = (point: GeoPoint | null) => (point === null ? null : geoPoint(point));

export async function createTeam(
  db: Database,
  identity: PanelIdentity,
  body: TeamCreateBody,
): Promise<TeamsResult<TeamSummary>> {
  if (!inScope(identity, body.departmentId)) return fail(DEPARTMENT_NOT_ELIGIBLE);
  try {
    return await runTeams(db, identity, async (tx) => {
      const departments = await tx.execute<{ id: string }>(
        // Só secretaria ligada (RF-13); a corrida com o desligamento fica com o gatilho
        // department_link_guard (0058).
        sql`SELECT id FROM departments
            WHERE tenant_id = ${identity.tenantId} AND id = ${body.departmentId} AND active`,
      );
      if (departments.rows.length === 0) throw new Refusal(DEPARTMENT_NOT_ELIGIBLE);
      const [team] = await tx
        .insert(teams)
        .values({
          tenantId: identity.tenantId,
          departmentId: body.departmentId,
          name: body.name,
          baseAddress: body.baseAddress,
          baseLocation: pointValue(body.baseLocation),
        })
        .returning({ id: teams.id });
      return (await queryTeams(tx, identity, team!.id))[0]!;
    });
  } catch (error) {
    if (isUniqueViolation(error) && violatedConstraint(error) === TEAM_NAME_CONSTRAINT) {
      return fail({ status: 409, code: 'team_name_taken' });
    }
    if (isPgError(error, '23514', 'department_inactive')) return fail(DEPARTMENT_NOT_ELIGIBLE);
    throw error;
  }
}

const DEPARTMENT_NOT_ELIGIBLE = { status: 422, code: 'department_not_eligible' } as const;
const TEAM_NOT_FOUND = { status: 404, code: 'team_not_found' } as const;
const AGENT_NOT_FOUND = { status: 404, code: 'agent_not_found' } as const;
const STAFF_ACCOUNT_NOT_ALLOWED = { status: 409, code: 'staff_account_not_allowed' } as const;

/** Conta da equipe interna não vira agente: cadastro (0026) ou reativação (trigger de memberships). */
const isStaffAccount = (error: unknown) => isPgError(error, '23514', 'staff_account_not_allowed');
const TEAM_NOT_ELIGIBLE = { status: 422, code: 'team_not_eligible' } as const;
const AGENT_OUT_OF_SCOPE = { status: 409, code: 'agent_out_of_scope' } as const;

export async function updateTeam(
  db: Database,
  identity: PanelIdentity,
  teamId: string,
  body: TeamUpdateBody,
): Promise<TeamsResult<TeamSummary>> {
  try {
    return await runTeams(db, identity, async (tx) => {
      if ((await queryTeams(tx, identity, teamId)).length === 0) throw new Refusal(TEAM_NOT_FOUND);
      await tx
        .update(teams)
        .set({
          name: body.name,
          baseAddress: body.baseAddress,
          baseLocation: pointValue(body.baseLocation),
        })
        .where(and(eq(teams.tenantId, identity.tenantId), eq(teams.id, teamId)));
      return (await queryTeams(tx, identity, teamId))[0]!;
    });
  } catch (error) {
    if (isUniqueViolation(error) && violatedConstraint(error) === TEAM_NAME_CONSTRAINT) {
      return fail({ status: 409, code: 'team_name_taken' });
    }
    throw error;
  }
}

// ── Agentes ──

type AgentQueryRow = {
  user_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  status: AgentRow['status'];
  last_active_ms: number | null;
  teams: AgentTeam[];
};

/** Equipes da pessoa na prefeitura (subconsulta sobre `m`, a membership de agente). */
const personTeamsSql = sql`
  FROM team_members tm
  JOIN teams t ON t.tenant_id = tm.tenant_id AND t.id = tm.team_id
  WHERE tm.tenant_id = m.tenant_id AND tm.user_id = m.user_id`;

/**
 * Agentes visíveis: uma linha por pessoa com alguma equipe no alcance (com `teamId`, que esteja
 * nessa equipe), com todas as equipes dela na prefeitura.
 */
async function queryAgents(
  tx: Transaction,
  identity: PanelIdentity,
  filter: { teamId?: string; userId?: string },
): Promise<AgentRow[]> {
  const result = await tx.execute<AgentQueryRow>(sql`
    SELECT u.id AS user_id, u.name, u.phone, u.email, m.status,
      (extract(epoch FROM u.last_active_at) * 1000)::float8 AS last_active_ms,
      coalesce((
        SELECT json_agg(
          json_build_object(
            'id', t.id, 'name', t.name,
            'inScope', (${scopeSql(identity, sql`t.department_id`)})
          ) ORDER BY lower(t.name), t.id)
        ${personTeamsSql}
      ), '[]'::json) AS teams
    FROM memberships m
    JOIN users u ON u.id = m.user_id
    WHERE m.tenant_id = ${identity.tenantId}
      AND m.role = 'field_agent'
      AND ${filter.userId ? sql`m.user_id = ${filter.userId}` : sql`true`}
      AND EXISTS (
        SELECT 1 ${personTeamsSql}
          AND ${filter.teamId ? sql`tm.team_id = ${filter.teamId}` : sql`true`}
          AND ${scopeSql(identity, sql`t.department_id`)}
      )
    ORDER BY (m.status = 'inactive'), lower(u.name), u.id
  `);
  return result.rows.map((row) => ({
    userId: row.user_id,
    name: row.name,
    phone: row.phone,
    email: row.email,
    status: row.status,
    lastActiveAt: row.last_active_ms === null ? null : new Date(row.last_active_ms).toISOString(),
    teams: row.teams,
  }));
}

/**
 * Trava a membership de agente da pessoa (inclusão, remoção e status em série) e devolve o status;
 * `undefined` se ela não é agente da prefeitura.
 */
async function lockAgentMembership(
  tx: Transaction,
  identity: PanelIdentity,
  userId: string,
): Promise<AgentRow['status'] | undefined> {
  const [row] = await tx
    .select({ status: memberships.status })
    .from(memberships)
    .where(
      and(
        eq(memberships.tenantId, identity.tenantId),
        eq(memberships.userId, userId),
        eq(memberships.role, 'field_agent'),
      ),
    )
    .for('update');
  return row?.status;
}

/**
 * Desativar e reativar valem para a prefeitura toda: só quem alcança todas as equipes da pessoa.
 * Quem não alcança alguma tira a pessoa só da sua equipe ("Remover desta equipe").
 */
async function requireAllTeamsInScope(tx: Transaction, identity: PanelIdentity, userId: string) {
  if (identity.departmentIds === null) return;
  const outside = await tx.execute<{ id: string }>(sql`
    SELECT t.id FROM team_members tm
    JOIN teams t ON t.tenant_id = tm.tenant_id AND t.id = tm.team_id
    WHERE tm.tenant_id = ${identity.tenantId}
      AND tm.user_id = ${userId}
      AND NOT (${scopeSql(identity, sql`t.department_id`)})
    LIMIT 1
  `);
  if (outside.rows.length > 0) throw new Refusal(AGENT_OUT_OF_SCOPE);
}

export async function loadTeamAgents(
  db: Database,
  identity: PanelIdentity,
  teamId: string,
): Promise<{ items: AgentRow[] } | undefined> {
  return run(db, identity, async (tx) => {
    if ((await queryTeams(tx, identity, teamId)).length === 0) return undefined;
    return { items: await queryAgents(tx, identity, { teamId }) };
  });
}

/** Nome de exibição e status da prefeitura do painel (a política de tenants deixa ler). */
export async function queryTenant(tx: Transaction, tenantId: string) {
  const [tenant] = await tx
    .select({ name: tenants.displayName, status: tenants.status })
    .from(tenants)
    .where(eq(tenants.id, tenantId));
  return tenant!;
}

/**
 * Cadastra o agente na equipe. Com a prefeitura ativa, devolve também o convite a enviar depois
 * do commit; em implantação, `invite` é nulo (o convite sai na ativação).
 */
export async function addAgent(
  db: Database,
  identity: PanelIdentity,
  teamId: string,
  body: AgentCreateBody,
): Promise<TeamsResult<{ agent: AgentRow; invite: InviteTarget | null }>> {
  try {
    return await runTeams(db, identity, async (tx) => {
      const [team] = await queryTeams(tx, identity, teamId);
      if (!team) throw new Refusal(TEAM_NOT_FOUND);

      const found = await tx.execute<{ id: string; email: string | null }>(
        sql`SELECT id, email FROM panel_find_or_create_agent_user(${body.name}, ${body.phone}, ${body.email})`,
      );
      const { id: userId, email } = found.rows[0]!;
      // Pessoa achada pelo celular que já tem outro e-mail: o convite iria para um endereço que
      // quem cadastra não conhece; recusa mostrando o e-mail mascarado.
      if (email !== null && email.toLowerCase() !== body.email) {
        throw new Refusal({ status: 409, code: 'email_mismatch', maskedEmail: maskEmail(email) });
      }

      // Já agente de outra equipe: entra nesta também (o painel avisa onde mais ela está).
      const status = await lockAgentMembership(tx, identity, userId);
      const already = await tx
        .select({ teamId: teamMembers.teamId })
        .from(teamMembers)
        .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, userId)));
      if (already.length > 0) throw new Refusal({ status: 409, code: 'agent_already_in_team' });

      // Convite só para quem passa a ser agente agora (novo ou reativado); quem já é agente em
      // outra equipe não recebe outro.
      let invited = false;
      if (status === undefined) {
        await tx
          .insert(memberships)
          .values({ tenantId: identity.tenantId, userId, role: 'field_agent', status: 'invited' });
        invited = true;
      } else if (status === 'inactive') {
        await requireAllTeamsInScope(tx, identity, userId);
        await setAgentStatus(tx, identity, userId, 'invited');
        invited = true;
      }
      await tx.insert(teamMembers).values({ tenantId: identity.tenantId, teamId, userId });

      const agent = (await queryAgents(tx, identity, { userId }))[0]!;
      const tenant = await queryTenant(tx, identity.tenantId);
      const invite: InviteTarget | null =
        invited && tenant.status === 'active'
          ? {
              kind: 'agent',
              userId,
              tenantId: identity.tenantId,
              to: email ?? body.email,
              name: agent.name,
              tenantName: tenant.name,
              teamNames: agent.teams.map((item) => item.name),
              phone: agent.phone ?? body.phone,
            }
          : null;
      return { agent, invite };
    });
  } catch (error) {
    const emailError = translateEmailError(error);
    if (emailError) return fail(emailError);
    if (isStaffAccount(error)) return fail(STAFF_ACCOUNT_NOT_ALLOWED);
    if (isUniqueViolation(error) && violatedConstraint(error) === PHONE_ACTIVE_CONSTRAINT) {
      return fail({ status: 409, code: 'phone_in_use' });
    }
    // Outro pedido pôs o agente nesta equipe entre a conferência e a inclusão.
    if (isUniqueViolation(error) && violatedConstraint(error) === TEAM_MEMBER_CONSTRAINT) {
      return fail({ status: 409, code: 'agent_already_in_team' });
    }
    throw error;
  }
}

/** Recusas do e-mail que o banco levanta pelo nome (panel_find_or_create_agent_user, 0056). */
const EMAIL_REFUSALS = [
  'email_change_not_allowed',
  'email_in_use',
  'email_in_other_account',
  'email_without_phone',
  'own_account_without_phone',
  'staff_email_not_allowed',
] as const;

/**
 * E-mail de outra conta, conta sem celular (de quem cadastra ou de outra pessoa), conta da equipe
 * interna ou pessoa cujo e-mail só o suporte troca (cadastro e troca de e-mail).
 */
function translateEmailError(error: unknown): TeamsError | undefined {
  const refusal = EMAIL_REFUSALS.find((code) => isPgError(error, '23514', code));
  if (refusal) return { status: 409, code: refusal };
  if (isUniqueViolation(error) && violatedConstraint(error) === USER_EMAIL_CONSTRAINT) {
    return { status: 409, code: 'email_in_use' };
  }
  return undefined;
}

const setAgentStatus = (
  tx: Transaction,
  identity: PanelIdentity,
  userId: string,
  status: AgentRow['status'],
) =>
  tx
    .update(memberships)
    .set({ status })
    .where(
      and(
        eq(memberships.tenantId, identity.tenantId),
        eq(memberships.userId, userId),
        eq(memberships.role, 'field_agent'),
      ),
    );

export async function updateAgent(
  db: Database,
  identity: PanelIdentity,
  userId: string,
  body: AgentUpdateBody,
): Promise<TeamsResult<AgentRow>> {
  try {
    return await runTeams(db, identity, async (tx) => {
      const [agent] = await queryAgents(tx, identity, { userId });
      if (!agent) throw new Refusal(AGENT_NOT_FOUND);

      switch (body.action) {
        case 'change_phone':
          await tx.execute(sql`SELECT panel_change_agent_phone(${userId}, ${body.phone})`);
          break;
        // Não reenvia o convite: quem troca usa "Reenviar convite" depois.
        case 'change_email':
          await tx.execute(sql`SELECT panel_change_agent_email(${userId}, ${body.email})`);
          break;
        case 'add_team': {
          if ((await queryTeams(tx, identity, body.teamId)).length === 0) {
            throw new Refusal(TEAM_NOT_ELIGIBLE);
          }
          await lockAgentMembership(tx, identity, userId);
          if (agent.teams.some((team) => team.id === body.teamId)) {
            throw new Refusal({ status: 409, code: 'agent_already_in_team' });
          }
          await tx
            .insert(teamMembers)
            .values({ tenantId: identity.tenantId, teamId: body.teamId, userId });
          break;
        }
        case 'remove_team': {
          if ((await queryTeams(tx, identity, body.teamId)).length === 0) {
            throw new Refusal(TEAM_NOT_ELIGIBLE);
          }
          // Com a membership travada, duas remoções simultâneas não deixam a pessoa sem equipe.
          await lockAgentMembership(tx, identity, userId);
          const current = await tx
            .select({ teamId: teamMembers.teamId })
            .from(teamMembers)
            .where(
              and(eq(teamMembers.tenantId, identity.tenantId), eq(teamMembers.userId, userId)),
            );
          if (!current.some((row) => row.teamId === body.teamId)) {
            throw new Refusal(TEAM_NOT_ELIGIBLE);
          }
          if (current.length === 1) throw new Refusal({ status: 409, code: 'agent_last_team' });
          await tx
            .delete(teamMembers)
            .where(
              and(
                eq(teamMembers.tenantId, identity.tenantId),
                eq(teamMembers.teamId, body.teamId),
                eq(teamMembers.userId, userId),
              ),
            );
          // Fora do alcance depois da remoção: devolve a linha sem a equipe removida.
          const after = (await queryAgents(tx, identity, { userId }))[0];
          return after ?? { ...agent, teams: agent.teams.filter((t) => t.id !== body.teamId) };
        }
        case 'deactivate':
          await requireAllTeamsInScope(tx, identity, userId);
          await setAgentStatus(tx, identity, userId, 'inactive');
          break;
        case 'reactivate': {
          await requireAllTeamsInScope(tx, identity, userId);
          const [row] = await tx
            .select({ lastActiveAt: users.lastActiveAt })
            .from(users)
            .where(eq(users.id, userId));
          await setAgentStatus(tx, identity, userId, row?.lastActiveAt ? 'active' : 'invited');
          break;
        }
      }
      return (await queryAgents(tx, identity, { userId }))[0]!;
    });
  } catch (error) {
    const emailError = translateEmailError(error);
    if (emailError) return fail(emailError);
    if (isStaffAccount(error)) return fail(STAFF_ACCOUNT_NOT_ALLOWED);
    if (isPgError(error, '23514', 'phone_change_not_allowed')) {
      return fail({ status: 409, code: 'phone_change_not_allowed' });
    }
    if (isPgError(error, 'P0002')) return fail(AGENT_NOT_FOUND);
    // Outro pedido pôs a pessoa nesta equipe entre a conferência e a inclusão.
    if (isUniqueViolation(error) && violatedConstraint(error) === TEAM_MEMBER_CONSTRAINT) {
      return fail({ status: 409, code: 'agent_already_in_team' });
    }
    if (isUniqueViolation(error) && violatedConstraint(error) === PHONE_ACTIVE_CONSTRAINT) {
      return fail({ status: 409, code: 'phone_in_use' });
    }
    throw error;
  }
}

/**
 * Convite do agente para "Reenviar convite": agente da prefeitura no alcance de quem pede, com a
 * prefeitura ativa, vínculo convidado ou ativo, conta ativa e e-mail.
 */
export async function loadAgentInvite(
  db: Database,
  identity: PanelIdentity,
  userId: string,
): Promise<TeamsResult<InviteTarget>> {
  return runTeams(db, identity, async (tx) => {
    const result = await tx.execute<{
      name: string;
      email: string | null;
      phone: string | null;
      status: AgentRow['status'];
      account_active: boolean;
      team_names: string[];
    }>(sql`
      SELECT u.name, u.email, u.phone, m.status,
        ARRAY(SELECT t.name ${personTeamsSql} ORDER BY lower(t.name), t.id) AS team_names,
        (u.account_status = 'active' AND u.deleted_at IS NULL) AS account_active
      FROM memberships m
      JOIN users u ON u.id = m.user_id
      WHERE m.tenant_id = ${identity.tenantId}
        AND m.user_id = ${userId}
        AND m.role = 'field_agent'
        AND EXISTS (SELECT 1 ${personTeamsSql} AND ${scopeSql(identity, sql`t.department_id`)})
    `);
    const agent = result.rows[0];
    if (!agent) throw new Refusal(AGENT_NOT_FOUND);
    const tenant = await queryTenant(tx, identity.tenantId);
    if (tenant.status !== 'active') throw new Refusal({ status: 409, code: 'tenant_not_active' });
    if (agent.status === 'inactive' || !agent.account_active || agent.phone === null) {
      throw new Refusal({ status: 409, code: 'invite_not_allowed' });
    }
    if (agent.email === null) throw new Refusal({ status: 409, code: 'email_missing' });
    return {
      kind: 'agent' as const,
      userId,
      tenantId: identity.tenantId,
      to: agent.email,
      name: agent.name,
      tenantName: tenant.name,
      teamNames: agent.team_names,
      phone: agent.phone,
    };
  });
}

// ── Setores ──

type DepartmentQueryRow = {
  id: string;
  name: string;
  kind: DepartmentRow['kind'];
  active: boolean;
  description: string | null;
  category_count: number;
  team_count: number;
  manager_count: number;
};

/** Postos no alcance, com as contagens; `departmentId` limita a um só. */
export async function queryDepartments(
  tx: Transaction,
  identity: PanelIdentity,
  departmentId?: string,
): Promise<DepartmentRow[]> {
  const result = await tx.execute<DepartmentQueryRow>(sql`
    SELECT d.id, d.name, d.kind, d.active, d.description,
      (SELECT count(*) FROM categories c
        WHERE c.tenant_id = d.tenant_id AND c.department_id = d.id)::int AS category_count,
      (SELECT count(*) FROM teams t
        WHERE t.tenant_id = d.tenant_id AND t.department_id = d.id)::int AS team_count,
      (SELECT count(*) FROM department_managers dm
        JOIN memberships m ON m.tenant_id = dm.tenant_id AND m.user_id = dm.user_id
          AND m.role = 'manager' AND m.status = 'active'
        WHERE dm.department_id = d.id)::int AS manager_count
    FROM departments d
    WHERE d.tenant_id = ${identity.tenantId}
      AND ${departmentId ? sql`d.id = ${departmentId}` : sql`true`}
      AND ${scopeSql(identity, sql`d.id`)}
    ORDER BY d.name, d.id
  `);
  return result.rows.map((row) => ({
    id: row.id,
    name: row.name,
    kind: row.kind,
    active: row.active,
    description: row.description,
    categoryCount: Number(row.category_count),
    teamCount: Number(row.team_count),
    managerCount: Number(row.manager_count),
  }));
}

export async function loadDepartments(
  db: Database,
  identity: PanelIdentity,
): Promise<DepartmentsResponse> {
  return { items: await run(db, identity, (tx) => queryDepartments(tx, identity)) };
}
