import { describe, expect, it } from 'vitest';
import { activeWorkTodo } from './team-errors';

const item = (status?: 'awaiting_review' | 'impeded' | 'in_execution') => ({
  occurrenceId: '99999999-9999-4999-8999-999999999991',
  protocol: '2026-000001',
  title: 'Buraco na via',
  ...(status ? { status } : {}),
});

describe('activeWorkTodo (A255)', () => {
  it('says what each listed situation needs', () => {
    expect(activeWorkTodo({ count: 2, items: [item('awaiting_review'), item('impeded')] })).toBe(
      'publique ou devolva o que espera revisão e decida o próximo passo das impedidas',
    );
    expect(activeWorkTodo({ count: 1, items: [item('in_execution')] })).toBe(
      'reatribua ou espere a equipe concluir as que estão em campo',
    );
  });

  it('covers every case when the list is cut short', () => {
    expect(activeWorkTodo({ count: 9, items: [item('awaiting_review')] })).toContain(
      'decida o próximo passo das impedidas',
    );
  });

  it('without the situation (older answer), falls back to the general phrase', () => {
    expect(activeWorkTodo({ count: 1, items: [item()] })).toBeNull();
  });
});
