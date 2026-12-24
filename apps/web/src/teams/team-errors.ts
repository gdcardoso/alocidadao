import { ApiError } from '@alocidadao/api-client';
import { teamErrorBodySchema, type TeamActiveWorkItem } from '@alocidadao/shared';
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
  if (names.length === 1) return `equipe ${names[0]}`;
  return `equipes ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names)}`;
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
