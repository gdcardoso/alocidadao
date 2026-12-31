import { describe, expect, it } from 'vitest';
import {
  announceQueueSort,
  compareQueueRows,
  describeQueueSort,
  nextQueueSort,
  parseQueueSortOption,
  queueSortOptions,
  readQueueSort,
  writeQueueSort,
  type SortableRow,
} from './queue-sort';

const ALL = ['opened', 'stage', 'due'] as const;

describe('readQueueSort', () => {
  it('without a choice is the newest opening first', () => {
    expect(readQueueSort(new URLSearchParams(), ALL)).toEqual({ sort: 'opened', order: 'desc' });
  });

  it('reads the column and the direction, with the first-click direction by default', () => {
    expect(readQueueSort(new URLSearchParams('ordem=prazo'), ALL)).toEqual({
      sort: 'due',
      order: 'asc',
    });
    expect(readQueueSort(new URLSearchParams('ordem=etapa&sentido=desc'), ALL)).toEqual({
      sort: 'stage',
      order: 'desc',
    });
  });

  it('a column the tab does not have, or an invalid direction, falls back', () => {
    expect(readQueueSort(new URLSearchParams('ordem=etapa'), ['opened', 'due'])).toEqual({
      sort: 'opened',
      order: 'desc',
    });
    expect(readQueueSort(new URLSearchParams('ordem=prazo&sentido=cima'), ALL)).toEqual({
      sort: 'due',
      order: 'asc',
    });
  });
});

describe('writeQueueSort', () => {
  const written = (choice: Parameters<typeof writeQueueSort>[1], initial = 'q=buraco') => {
    const search = new URLSearchParams(initial);
    writeQueueSort(search, choice);
    return search.toString();
  };

  it('keeps the other parameters and leaves the default out', () => {
    expect(written({ sort: 'opened', order: 'desc' }, 'q=buraco&ordem=prazo&sentido=desc')).toBe(
      'q=buraco',
    );
  });

  it('writes the direction only when it differs from the first click', () => {
    expect(written({ sort: 'due', order: 'asc' })).toBe('q=buraco&ordem=prazo');
    expect(written({ sort: 'due', order: 'desc' })).toBe('q=buraco&ordem=prazo&sentido=desc');
    expect(written({ sort: 'opened', order: 'asc' })).toBe('q=buraco&ordem=abertura&sentido=asc');
  });
});

describe('nextQueueSort', () => {
  it('the same column inverts; another starts in its own direction', () => {
    expect(nextQueueSort({ sort: 'opened', order: 'desc' }, 'opened')).toEqual({
      sort: 'opened',
      order: 'asc',
    });
    expect(nextQueueSort({ sort: 'opened', order: 'desc' }, 'due')).toEqual({
      sort: 'due',
      order: 'asc',
    });
  });
});

describe('textos da ordem', () => {
  it('describes and announces the active order', () => {
    expect(describeQueueSort({ sort: 'due', order: 'asc' })).toBe('prazo mais próximo primeiro');
    expect(announceQueueSort({ sort: 'opened', order: 'desc' })).toBe(
      'Ordenado por abertura, mais recentes primeiro',
    );
  });
});

describe('compareQueueRows', () => {
  const row = (id: string, openedAt: string, extra: Partial<SortableRow> = {}): SortableRow => ({
    occurrenceId: id,
    protocol: `2026-00000${id}`,
    openedAt,
    ...extra,
  });
  const a = row('1', '2026-12-28T10:00:00.000Z', {
    stepDueAt: '2026-12-31T00:00:00.000Z',
    stepName: 'Triagem',
  });
  const b = row('2', '2026-12-30T10:00:00.000Z', { stepDueAt: null, stepName: 'análise' });
  const c = row('3', '2026-12-29T10:00:00.000Z', {
    stepDueAt: '2027-01-05T00:00:00.000Z',
    stepName: 'Triagem',
  });
  const ids = (rows: SortableRow[]) => rows.map((item) => item.occurrenceId);

  it('opening, newest first, ties by protocol', () => {
    const tie = row('4', b.openedAt);
    expect(
      ids([a, b, c, tie].toSorted(compareQueueRows({ sort: 'opened', order: 'desc' }))),
    ).toEqual(['4', '2', '3', '1']);
  });

  it('due puts the rows without a deadline last in both directions', () => {
    expect(ids([a, b, c].toSorted(compareQueueRows({ sort: 'due', order: 'asc' })))).toEqual([
      '1',
      '3',
      '2',
    ]);
    expect(ids([a, b, c].toSorted(compareQueueRows({ sort: 'due', order: 'desc' })))).toEqual([
      '3',
      '1',
      '2',
    ]);
  });

  it('stage ignores case and ties by the nearest deadline', () => {
    expect(ids([a, b, c].toSorted(compareQueueRows({ sort: 'stage', order: 'asc' })))).toEqual([
      '2',
      '1',
      '3',
    ]);
  });
});

describe('queueSortOptions', () => {
  it('lists each sort in both directions, the first-click one first', () => {
    expect(queueSortOptions(['opened', 'due'])).toEqual([
      { value: 'opened-desc', label: 'abertura mais recente' },
      { value: 'opened-asc', label: 'abertura mais antiga' },
      { value: 'due-asc', label: 'prazo mais próximo' },
      { value: 'due-desc', label: 'prazo mais distante' },
    ]);
    expect(parseQueueSortOption('due-desc')).toEqual({ sort: 'due', order: 'desc' });
  });
});
