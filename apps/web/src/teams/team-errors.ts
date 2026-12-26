import { ApiError } from '@alocidadao/api-client';
import {
  teamErrorBodySchema,
  type TeamActiveWorkItem,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import { NETWORK_ERROR_MESSAGE, UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';

/** Campo extra de texto do corpo de um `ApiError` (ex.: `teamName`). */
export function apiErrorField(error: unknown, key: string): string | undefined {
  if (!(error instanceof ApiError)) return undefined;
  const value = (error.body as Record<string, unknown> | null)?.[key];
  return typeof value === 'string' ? value : undefined;
}

/** Mensagem geral para falhas que o diálogo não trata no campo. */
export function generalErrorMessage(error: unknown): string {
  return error instanceof ApiError ? UNEXPECTED_ERROR_MESSAGE : NETWORK_ERROR_MESSAGE;
}

/** "equipe X" ou "equipes X e Y". */
export function teamsLabel(names: readonly string[]): string {
  if (names.length === 1) return teamRef(names[0]!);
  // "equipes Obras – Centro e Obras – Norte", não "equipes Equipe Obras – Centro e Equipe…".
  const bare = names.every((name) => TEAM_PREFIX.test(name))
    ? names.map((name) => name.replace(TEAM_PREFIX, ''))
    : names;
  return `equipes ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(bare)}`;
}

const TEAM_PREFIX = /^equipe\s+/i;

/**
 * A equipe pelo nome, para entrar numa frase ("Desativar a {teamRef}?", "removido da {teamRef}"):
 * "equipe Obras · Centro", ou o próprio nome quando ele já começa por "Equipe" ("Equipe Obras –
 * Centro"), sem "a equipe Equipe…" (A52). No começo da frase, `capitalize`.
 */
export function teamRef(name: string): string {
  return TEAM_PREFIX.test(name) ? name : `equipe ${name}`;
}

/** Primeira letra maiúscula (início de frase: "Equipe Obras · Centro desativada."). */
export function capitalize(text: string): string {
  return text.charAt(0).toUpperCase() + text.slice(1);
}

/** Recusa de desativar, reativar ou cadastrar de novo quem tem equipe fora do alcance. */
export const OUT_OF_SCOPE_MESSAGE =
  'Este agente também está em equipes de outras secretarias. Só o admin da prefeitura pode desativá-lo ou reativá-lo.';

/** Atividades em andamento que impedem mover ou desativar a equipe (409 do #23), ou null. */
export function activeWorkFromError(error: unknown): TeamActiveWork | null {
  if (!(error instanceof ApiError)) return null;
  const parsed = teamErrorBodySchema.safeParse(error.body);
  if (!parsed.success || parsed.data.code !== 'team_has_active_work_orders') return null;
  return { count: parsed.data.count ?? 0, items: parsed.data.items ?? [] };
}

export interface TeamActiveWork {
  count: number;
  items: TeamActiveWorkItem[];
}

/** Equipe desativada que já usa o nome digitado (`team_name_taken` com `inactiveTeamId`). */
export function inactiveTeamIdFromError(error: unknown): string | undefined {
  return apiErrorField(error, 'inactiveTeamId');
}

/** Na reativação: a secretaria atual da equipe foi desligada e é preciso escolher outra. */
export function isDepartmentInactiveError(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return teamErrorBodySchema.safeParse(error.body).data?.departmentInactive === true;
}

export const TEAM_NAME_TAKEN_MESSAGE = 'Já existe uma equipe com este nome.';
export const TEAM_NAME_TAKEN_INACTIVE_MESSAGE =
  'Já existe uma equipe desativada com este nome. Reative-a em vez de criar outra, ou use outro nome.';
export const TEAM_DEACTIVATED_NO_AGENT_MESSAGE =
  'Esta equipe foi desativada e não recebe agentes. Reative-a antes de adicionar alguém.';
export const TEAM_GONE_MESSAGE =
  'Esta equipe não está mais disponível para você. A lista foi atualizada.';
export const TEAM_ALREADY_ACTIVE_MESSAGE =
  'Esta equipe já foi reativada por outra pessoa. A lista foi atualizada.';
export const TEAM_INACTIVE_MESSAGE =
  'Esta equipe está desativada. Para colocá-la em outra secretaria, reative-a escolhendo a nova.';

/**
 * O que fazer depende da situação: "conclua ou reatribua" mandava reatribuir o que só espera a
 * revisão do próprio gestor (A255). Com a lista incompleta, cobre todos os casos.
 */
export function activeWorkTodo(work: TeamActiveWork): string | null {
  const statuses = new Set<WorkOrderStatus | undefined>(work.items.map((item) => item.status));
  // Sem a situação (resposta antiga): a frase geral de antes.
  if (work.items.every((item) => item.status === undefined)) return null;
  const complete = work.items.length === work.count && !statuses.has(undefined);
  const has = (...wanted: WorkOrderStatus[]) =>
    !complete || wanted.some((status) => statuses.has(status));
  const parts = [
    has('awaiting_review') && 'publique ou devolva o que espera revisão',
    has('impeded') && 'decida o próximo passo das impedidas',
    has('assigned', 'in_execution', 'rework_requested') &&
      'reatribua ou espere a equipe concluir as que estão em campo',
  ].filter((part): part is string => Boolean(part));
  if (parts.length === 1) return parts[0]!;
  return `${parts.slice(0, -1).join(', ')} e ${parts.at(-1)!}`;
}
