import { describe, expect, it } from 'vitest';
import { matchesQueueSearch } from './queue-search';

const row = { protocol: '2026-000007', address: 'Rua Ipê, 120 – São José' };

describe('matchesQueueSearch (A324)', () => {
  it('finds the protocol by the spoken number, with or without year and zeros', () => {
    expect(matchesQueueSearch(row, '7')).toBe(true);
    expect(matchesQueueSearch(row, '000007')).toBe(true);
    expect(matchesQueueSearch(row, '2026-7')).toBe(true);
    expect(matchesQueueSearch(row, '2025-7')).toBe(false);
    expect(matchesQueueSearch(row, '70')).toBe(false);
  });

  it('finds a piece of the address ignoring accents and case', () => {
    expect(matchesQueueSearch(row, 'sao jose')).toBe(true);
    expect(matchesQueueSearch(row, 'IPÊ')).toBe(true);
    expect(matchesQueueSearch(row, 'Centro')).toBe(false);
    expect(matchesQueueSearch({ ...row, address: null }, 'Centro')).toBe(false);
  });

  it('keeps every row with an empty term', () => {
    expect(matchesQueueSearch(row, '  ')).toBe(true);
  });
});
