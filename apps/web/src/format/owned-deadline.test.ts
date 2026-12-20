import { describe, expect, it } from 'vitest';
import { ownedDeadline } from './owned-deadline';

describe('ownedDeadline', () => {
  it('põe o dono antes da etiqueta do prazo', () => {
    expect(ownedDeadline('Revisão', 'Atrasada há 44 dias')).toBe('Revisão atrasada há 44 dias');
    expect(ownedDeadline('Decisão', 'Vence amanhã')).toBe('Decisão vence amanhã');
  });
});
