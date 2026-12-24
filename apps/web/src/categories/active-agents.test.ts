import type { TeamSummary } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { activeAgentsByDepartment } from './active-agents';

const team = (overrides: Partial<TeamSummary>): TeamSummary => ({
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  name: 'Asfalto',
  departmentId: 'obras',
  departmentName: 'Obras',
  baseAddress: null,
  baseLocation: null,
  agentCount: 2,
  activeAgentCount: 2,
  openWorkOrderCount: 0,
  active: true,
  deactivatedAt: null,
  ...overrides,
});

describe('activeAgentsByDepartment', () => {
  it('soma os agentes ativos das equipes ativas de cada secretaria', () => {
    const result = activeAgentsByDepartment([
      team({ activeAgentCount: 2 }),
      team({ activeAgentCount: 1 }),
      team({ departmentId: 'limpeza', activeAgentCount: 3 }),
    ]);
    expect(result.get('obras')).toBe(3);
    expect(result.get('limpeza')).toBe(3);
  });

  it('ignora a equipe desativada, mesmo com agentes ativos', () => {
    const result = activeAgentsByDepartment([
      team({ active: false, deactivatedAt: '2026-12-20T12:00:00.000Z', activeAgentCount: 4 }),
    ]);
    expect(result.get('obras')).toBeUndefined();
  });
});
