import { describe, expect, it } from 'vitest';
import { serviceEndedFor } from './service-ended';

describe('serviceEndedFor', () => {
  it('a request the city still had to handle becomes read-only, the utility pending included (#14)', () => {
    for (const status of [
      'open',
      'in_progress',
      'pending_utility',
      'awaiting_confirmation',
    ] as const) {
      expect(serviceEndedFor(status, true)).toBe(true);
      expect(serviceEndedFor(status, false)).toBe(false);
    }
    for (const status of ['completed', 'rejected', 'cancelled'] as const) {
      expect(serviceEndedFor(status, true)).toBe(false);
    }
  });
});
