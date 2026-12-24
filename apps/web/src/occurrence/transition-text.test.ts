import type { AvailableWorkflowTransition } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { EMPTY_TRANSITION_TEXTS, transitionCitizensRead } from './transition-text';

function transition(over: Partial<AvailableWorkflowTransition> = {}): AvailableWorkflowTransition {
  return {
    id: 't',
    key: 'pendente_concessionaria',
    label: 'Pendente da concessionária',
    toStepId: 's',
    toStepKey: 'pendente_concessionaria',
    toStepName: 'Pendente (concessionária)',
    toStepType: 'review',
    toPublicStatus: 'pending_utility',
    toStepSlaDays: null,
    toDepartmentId: null,
    toDepartmentName: null,
    requirements: { comment: false, reason: false, team: false, dueDate: false, photo: false },
    visibleToCitizen: true,
    ...over,
  } as AvailableWorkflowTransition;
}

describe('transitionCitizensRead', () => {
  it('an optional visible note only counts once written (#14 QA)', () => {
    const t = transition();
    expect(transitionCitizensRead(t, EMPTY_TRANSITION_TEXTS)).toBe(false);
    expect(transitionCitizensRead(t, { ...EMPTY_TRANSITION_TEXTS, comment: '  ' })).toBe(false);
    expect(transitionCitizensRead(t, { ...EMPTY_TRANSITION_TEXTS, comment: 'Protocolo 1' })).toBe(
      true,
    );
    // Sem os textos (prévia sem campos), vale a regra da transição.
    expect(transitionCitizensRead(t)).toBe(true);
  });

  it('a required visible text always counts, and an internal one never does', () => {
    const reject = transition({
      requirements: { comment: false, reason: true, team: false, dueDate: false, photo: false },
    });
    expect(transitionCitizensRead(reject, EMPTY_TRANSITION_TEXTS)).toBe(true);
    expect(
      transitionCitizensRead(transition({ visibleToCitizen: false }), {
        ...EMPTY_TRANSITION_TEXTS,
        comment: 'interno',
      }),
    ).toBe(false);
  });
});
