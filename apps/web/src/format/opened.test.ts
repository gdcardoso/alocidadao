import { describe, expect, it } from 'vitest';
import { formatOpened, formatOpenedAgo } from './opened';

// 12:00 de 30/12/2026 em Brasília (UTC-3).
const NOW = new Date('2026-12-30T15:00:00Z');
const ago = (ms: number) => new Date(NOW.getTime() - ms);
const MIN = 60_000;
const HOUR = 60 * MIN;
const NBSP = '\u00a0';

describe('formatOpenedAgo', () => {
  it('less than a minute is "agora há pouco"', () => {
    expect(formatOpenedAgo(ago(30_000), NOW)).toBe('agora há pouco');
    // Relógio adiantado no aparelho: não vira tempo negativo.
    expect(formatOpenedAgo(new Date(NOW.getTime() + MIN), NOW)).toBe('agora há pouco');
  });

  it('minutes and hours', () => {
    expect(formatOpenedAgo(ago(5 * MIN), NOW)).toBe(`há${NBSP}5${NBSP}min`);
    expect(formatOpenedAgo(ago(2 * HOUR + 10 * MIN), NOW)).toBe(`há${NBSP}2${NBSP}h`);
    // Ontem às 23:00, agora 12:00: ainda em horas.
    expect(formatOpenedAgo(new Date('2026-12-30T02:00:00Z'), NOW)).toBe(`há${NBSP}13${NBSP}h`);
  });

  it('the day before in Brasília is "ontem", then days', () => {
    expect(formatOpenedAgo(ago(25 * HOUR), NOW)).toBe('ontem');
    expect(formatOpenedAgo(ago(3 * 24 * HOUR), NOW)).toBe(`há${NBSP}3${NBSP}dias`);
    // 28/12 às 23:30 em Brasília (02:30 UTC de 29/12): dois dias de calendário.
    expect(formatOpenedAgo(new Date('2026-12-29T02:30:00Z'), NOW)).toBe(`há${NBSP}2${NBSP}dias`);
  });
});

describe('formatOpened', () => {
  it('joins the date, the time and the elapsed time', () => {
    expect(formatOpened(new Date('2026-12-30T12:53:00Z'), NOW)).toBe(
      `30 dez, 09:53 · há${NBSP}2${NBSP}h`,
    );
  });
});
