import type { TeamSummary } from '@alocidadao/shared';

/**
 * Agentes ativos por secretaria, para o aviso "Sem agente ativo". Equipe desativada não recebe
 * atividade e fica de fora, como no `teamCount` da API (#23).
 */
export function activeAgentsByDepartment(teams: readonly TeamSummary[]): Map<string, number> {
  const byDepartment = new Map<string, number>();
  for (const team of teams) {
    if (!team.active) continue;
    byDepartment.set(
      team.departmentId,
      (byDepartment.get(team.departmentId) ?? 0) + team.activeAgentCount,
    );
  }
  return byDepartment;
}
