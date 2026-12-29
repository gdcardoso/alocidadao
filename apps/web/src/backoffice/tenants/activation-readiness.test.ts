import { describe, expect, it } from 'vitest';
import { joinPt, missingForActivation } from './activation-readiness';

describe('prontidão para ativar (J04)', () => {
  it('lista o que falta, na ordem da implantação', () => {
    expect(
      missingForActivation({ teamCount: 0, activeAgentCount: 0, activeCategoryCount: 0 }),
    ).toEqual(['atividade liberada', 'equipe', 'agente ativo']);
    expect(
      missingForActivation({ teamCount: 2, activeAgentCount: 0, activeCategoryCount: 5 }),
    ).toEqual(['agente ativo']);
  });

  it('nada falta: sem aviso', () => {
    expect(
      missingForActivation({ teamCount: 1, activeAgentCount: 3, activeCategoryCount: 4 }),
    ).toEqual([]);
    expect(missingForActivation(undefined)).toEqual([]);
  });

  it('junta em português', () => {
    expect(joinPt(['a'])).toBe('a');
    expect(joinPt(['a', 'b'])).toBe('a e b');
    expect(joinPt(['a', 'b', 'c'])).toBe('a, b e c');
    expect(joinPt(['equipe', 'agente ativo'], 'nem')).toBe('equipe nem agente ativo');
  });
});
