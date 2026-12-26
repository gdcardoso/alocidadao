import { describe, expect, it } from 'vitest';
import { agentsText } from './agents-text';

describe('agentsText', () => {
  it('diz quantos podem receber atividade, no mesmo texto no painel e no backoffice', () => {
    expect(agentsText({ agentCount: 0, activeAgentCount: 0 })).toBe('Nenhum agente ativo');
    expect(agentsText({ agentCount: 1, activeAgentCount: 1 })).toBe('1 agente ativo');
    expect(agentsText({ agentCount: 3, activeAgentCount: 3 })).toBe('3 agentes ativos');
    expect(agentsText({ agentCount: 1, activeAgentCount: 0 })).toBe('0 de 1 agente ativo');
    expect(agentsText({ agentCount: 3, activeAgentCount: 2 })).toBe('2 de 3 agentes ativos');
  });
});
