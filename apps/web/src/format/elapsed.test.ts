import { describe, expect, it } from 'vitest';
import { formatElapsed, formatElapsedShort } from './elapsed';

const now = new Date('2026-10-26T12:00:00Z');
const ago = (ms: number) => new Date(now.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe('formatElapsed', () => {
  it('elapsed formats minutes, hours and days', () => {
    expect(formatElapsed(ago(0), now)).toBe('há\u00a01\u00a0min');
    expect(formatElapsed(ago(59_000), now)).toBe('há\u00a01\u00a0min');
    expect(formatElapsed(ago(2 * MIN), now)).toBe('há\u00a02\u00a0min');
    expect(formatElapsed(ago(59 * MIN), now)).toBe('há\u00a059\u00a0min');
    expect(formatElapsed(ago(60 * MIN), now)).toBe('há\u00a01\u00a0h');
    expect(formatElapsed(ago(23 * HOUR + 59 * MIN), now)).toBe('há\u00a023\u00a0h');
    expect(formatElapsed(ago(DAY), now)).toBe('há\u00a01\u00a0dia');
    expect(formatElapsed(ago(2 * DAY + 5 * HOUR), now)).toBe('há\u00a02\u00a0dias');

    expect(formatElapsedShort(ago(5 * MIN), now)).toBe('5\u00a0min');
    expect(formatElapsedShort(ago(3 * HOUR), now)).toBe('3\u00a0h');
    expect(formatElapsedShort(ago(DAY), now)).toBe('1\u00a0dia');
    expect(formatElapsedShort(ago(10 * DAY), now)).toBe('10\u00a0dias');
  });

  it('treats less than a minute and a future date as one minute', () => {
    expect(formatElapsed(new Date(now.getTime() + HOUR), now)).toBe('há\u00a01\u00a0min');
  });
});
