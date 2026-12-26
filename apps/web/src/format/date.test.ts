import { describe, expect, it } from 'vitest';
import { formatDate, formatDateTime, formatDayMonth, formatFullDateTime } from './date';

describe('formatDayMonth', () => {
  it('formats day and short month in Brasília time', () => {
    expect(formatDayMonth(new Date('2026-10-20T15:00:00Z'))).toBe('20 out');
    expect(formatDayMonth(new Date('2026-01-05T12:00:00Z'))).toBe('5 jan');
    // 02:00 UTC ainda é o dia anterior em Brasília (UTC-3).
    expect(formatDayMonth(new Date('2026-03-01T02:00:00Z'))).toBe('28 fev');
  });

  it('adds the year only to dates outside the current year (A305)', () => {
    const now = new Date('2026-12-26T12:00:00Z');
    expect(formatDayMonth(new Date('2026-11-02T12:00:00Z'), now)).toBe('2 nov');
    expect(formatDayMonth(new Date('2025-11-02T12:00:00Z'), now)).toBe('2 nov 2025');
    expect(formatDayMonth(new Date('2027-01-10T12:00:00Z'), now)).toBe('10 jan 2027');
    // 31/12 às 23h em Brasília ainda é deste ano, mesmo já sendo 1º de janeiro em UTC.
    expect(formatDayMonth(new Date('2027-01-01T02:00:00Z'), now)).toBe('31 dez');
  });
});

describe('formatDateTime', () => {
  it('formats day, month and time in Brasília time', () => {
    expect(formatDateTime(new Date('2026-10-21T18:40:00Z'))).toBe('21 out, 15:40');
    expect(formatDateTime(new Date('2026-10-22T12:10:00Z'))).toBe('22 out, 09:10');
    // Meia-noite em Brasília aparece como 00:00, não 24:00.
    expect(formatDateTime(new Date('2026-10-22T03:05:00Z'))).toBe('22 out, 00:05');
  });
});

describe('formatDate', () => {
  it('formats day, month and year in Brasília time', () => {
    expect(formatDate(new Date('2026-10-20T15:00:00Z'))).toBe('20 out 2026');
    expect(formatDate(new Date('2027-01-01T01:00:00Z'))).toBe('31 dez 2026');
  });
});

describe('formatFullDateTime', () => {
  it('formats day, short month, year and hour in Brasília time', () => {
    expect(formatFullDateTime(new Date('2026-10-21T18:40:00Z'))).toBe('21 out 2026, 15:40');
    expect(formatFullDateTime(new Date('2027-01-01T01:05:00Z'))).toBe('31 dez 2026, 22:05');
  });
});
