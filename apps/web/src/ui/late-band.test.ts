import { describe, expect, it } from 'vitest';
import { lateBand, lateSummary, triageLateBand } from './late-band';

const now = new Date('2026-12-15T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

describe('late band', () => {
  it('splits overdue into late (up to 7 days) and very late', () => {
    expect(lateBand(null, now)).toBe('none');
    expect(lateBand(daysAgo(-1), now)).toBe('none');
    expect(lateBand(daysAgo(2), now)).toBe('late');
    expect(lateBand(daysAgo(7), now)).toBe('late');
    expect(lateBand(daysAgo(8), now)).toBe('very-late');
  });

  it('triage is due 72 h after it opens', () => {
    expect(triageLateBand(daysAgo(2), now)).toBe('none');
    expect(triageLateBand(daysAgo(4), now)).toBe('late');
    expect(triageLateBand(daysAgo(11), now)).toBe('very-late');
  });

  it('summarizes the count and the oldest', () => {
    expect(lateSummary(0, null)).toBe('');
    expect(lateSummary(1, '3 dias')).toBe('1 atrasada, a mais antiga há 3 dias');
    expect(lateSummary(13, '40 dias', 'a mais atrasada há')).toBe(
      '13 atrasadas, a mais atrasada há 40 dias',
    );
  });
});
