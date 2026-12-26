import type { TeamOption } from '@alocidadao/shared';
import { formatDistance } from '../format/distance';

/**
 * `3 agentes ativos · 4 atividades abertas · base a 1,1 km` (sem base, sem o último trecho). A
 * distância é até uma ocorrência: em lote (`withDistance` false) ela sai.
 */
export function teamMeta(team: TeamOption, withDistance = true): string {
  // O mesmo texto das Equipes ("2 agentes ativos"); sem nenhum, o selo "Sem agente ativo" já diz
  // e a meta não repete com "0 agentes" (A263).
  const agents =
    team.activeAgentCount === 0
      ? null
      : team.activeAgentCount === 1
        ? '1 agente ativo'
        : `${team.activeAgentCount} agentes ativos`;
  const open =
    team.openWorkOrderCount === 1
      ? '1 atividade aberta'
      : `${team.openWorkOrderCount} atividades abertas`;
  const parts = agents ? [agents, open] : [open];
  if (withDistance && team.baseDistanceM !== null)
    parts.push(`base a ${formatDistance(team.baseDistanceM)}`);
  return parts.join(' · ');
}

/** A equipe tem quem receba a atividade agora. */
export const hasActiveAgent = (team: TeamOption) => team.activeAgentCount > 0;

/** Equipes com agente ativo primeiro; em cada grupo, a ordem da API (a mais perto antes). */
export function byAvailability<T extends TeamOption>(teams: readonly T[]): T[] {
  return [...teams.filter(hasActiveAgent), ...teams.filter((team) => !hasActiveAgent(team))];
}

/**
 * Equipe que já vem marcada: a sugerida, se tem agente ativo; senão a primeira que tem.
 * Sem nenhuma com agente, nenhuma vem marcada: a pessoa escolhe sabendo que ninguém recebe.
 */
export function defaultTeamId(
  teams: readonly TeamOption[],
  suggestedTeamId: string | null,
): string | null {
  const suggested = teams.find((team) => team.id === suggestedTeamId);
  if (suggested && hasActiveAgent(suggested)) return suggested.id;
  return teams.find(hasActiveAgent)?.id ?? null;
}
