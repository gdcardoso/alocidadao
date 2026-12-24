import { describe, expect, it } from 'vitest';
import { otherOccurrenceStays } from './merge-rule.js';

const base = {
  openedHasWorkOrder: false,
  otherHasWorkOrder: false,
  openedStatus: 'triage',
  otherStatus: 'triage',
};

describe('otherOccurrenceStays', () => {
  it('a que tem atividade fica; sem atividade, a aberta no painel', () => {
    expect(otherOccurrenceStays(base)).toBe(false);
    expect(otherOccurrenceStays({ ...base, otherHasWorkOrder: true })).toBe(true);
    expect(otherOccurrenceStays({ ...base, openedHasWorkOrder: true })).toBe(false);
  });

  it('sem atividade, a pendente da concessionária fica (#14)', () => {
    expect(otherOccurrenceStays({ ...base, otherStatus: 'pending_utility' })).toBe(true);
    expect(otherOccurrenceStays({ ...base, openedStatus: 'pending_utility' })).toBe(false);
    expect(
      otherOccurrenceStays({
        ...base,
        openedStatus: 'pending_utility',
        otherStatus: 'pending_utility',
      }),
    ).toBe(false);
    // A atividade vale mais que a pendência.
    expect(
      otherOccurrenceStays({ ...base, otherStatus: 'pending_utility', openedHasWorkOrder: true }),
    ).toBe(false);
  });
});
