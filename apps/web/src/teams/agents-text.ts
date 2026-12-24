import type { TeamSummary } from '@alocidadao/shared';

/**
 * Agentes da equipe, no mesmo texto no painel e no backoffice. Quem pode receber atividade conta
 * à parte: "2 agentes" com um só convidado parecia uma equipe pronta. Todos ativos: "2 agentes
 * ativos"; senão, "1 de 2 agentes ativos". O total soma ativos e convidados; o desativado não
 * conta (não recebe atividade e some da contagem até ser reativado).
 */
export function agentsText(team: Pick<TeamSummary, 'agentCount' | 'activeAgentCount'>): string {
  if (team.agentCount === 0) return '0 agentes';
  if (team.activeAgentCount === team.agentCount) {
    return team.agentCount === 1 ? '1 agente ativo' : `${team.agentCount} agentes ativos`;
  }
  return `${team.activeAgentCount} de ${team.agentCount} ${team.agentCount === 1 ? 'agente ativo' : 'agentes ativos'}`;
}
