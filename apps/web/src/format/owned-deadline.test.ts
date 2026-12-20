import { describe, expect, it } from 'vitest';
import { deadlineFor, ownedDeadline } from './owned-deadline';

describe('ownedDeadline', () => {
  it('põe o dono antes da etiqueta do prazo', () => {
    expect(ownedDeadline('Revisão', 'Atrasada há 44 dias')).toBe('Revisão atrasada há 44 dias');
    expect(ownedDeadline('Decisão', 'Vence amanhã')).toBe('Decisão vence amanhã');
  });

  it('dá o dono pela situação da atividade e deixa o resto como está', () => {
    expect(deadlineFor('awaiting_review', 'Atrasada há 45 dias')).toBe(
      'Revisão atrasada há 45 dias',
    );
    expect(deadlineFor('impeded', 'Vence hoje')).toBe('Decisão vence hoje');
    expect(deadlineFor('assigned', 'Atrasada há 2 dias')).toBe('Atrasada há 2 dias');
    expect(deadlineFor(null, 'Atrasada há 2 dias')).toBe('Atrasada há 2 dias');
  });
});
