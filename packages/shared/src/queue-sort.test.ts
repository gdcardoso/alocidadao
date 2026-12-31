import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { TRIAGE_SORTS, queueSortFields, resolveQueueSort } from './queue-sort.js';

describe('resolveQueueSort', () => {
  it('without a choice sorts by opening, newest first', () => {
    expect(resolveQueueSort({})).toEqual({ sort: 'opened', order: 'desc' });
  });

  it('without an order uses the first-click order of the sort', () => {
    expect(resolveQueueSort({ sort: 'due' })).toEqual({ sort: 'due', order: 'asc' });
    expect(resolveQueueSort({ sort: 'stage' })).toEqual({ sort: 'stage', order: 'asc' });
  });

  it('keeps an explicit order', () => {
    expect(resolveQueueSort({ sort: 'opened', order: 'asc' })).toEqual({
      sort: 'opened',
      order: 'asc',
    });
  });
});

describe('queueSortFields', () => {
  const schema = z.object(queueSortFields(TRIAGE_SORTS));

  it('accepts the sorts of the tab', () => {
    expect(schema.parse({ sort: 'due', order: 'desc' })).toEqual({ sort: 'due', order: 'desc' });
    expect(schema.parse({})).toEqual({});
  });

  it('refuses a sort the tab does not have', () => {
    expect(schema.safeParse({ sort: 'stage' }).success).toBe(false);
    expect(schema.safeParse({ order: 'up' }).success).toBe(false);
  });
});
