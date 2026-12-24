import { describe, expect, it } from 'vitest';
import {
  expiredText,
  lateBand,
  lateSummary,
  queueBands,
  SEVERE_LATE_DAYS,
  WORST_COUNT,
} from './late-band';

const now = new Date('2026-12-15T12:00:00Z');
const daysAgo = (days: number) => new Date(now.getTime() - days * 86_400_000);

describe('late band', () => {
  it('a deadline alone is mild up to 7 days past due and late after that', () => {
    expect(lateBand(null, now)).toBe('none');
    expect(lateBand(daysAgo(-1), now)).toBe('none');
    expect(lateBand(daysAgo(2), now)).toBe('mild');
    expect(lateBand(daysAgo(SEVERE_LATE_DAYS), now)).toBe('mild');
    expect(lateBand(daysAgo(SEVERE_LATE_DAYS + 1), now)).toBe('late');
    expect(lateBand(daysAgo(40), now)).toBe('late');
  });

  it('in a queue the worst ones get the priority mark, even when all are late', () => {
    const rows: { id: string; due: string | null }[] = [5, 40, 1, 20, 30, -2].map((late, i) => ({
      id: `r${i}`,
      due: daysAgo(late).toISOString(),
    }));
    rows.push({ id: 'none', due: null });
    const bandOf = queueBands(
      rows,
      (row) => row.id,
      (row) => row.due,
      now,
    );
    expect(WORST_COUNT).toBe(3);
    // As três que mais passaram do prazo (40, 30 e 20 dias) levam "Mais atrasada"; das outras,
    // 5 dias é leve e 1 dia também.
    expect(rows.map((row) => [row.id, bandOf(row)])).toEqual([
      ['r0', 'mild'],
      ['r1', 'worst'],
      ['r2', 'mild'],
      ['r3', 'worst'],
      ['r4', 'worst'],
      ['r5', 'none'],
      ['none', 'none'],
    ]);
  });

  it('whole day groups enter from the top while they fit in WORST_COUNT', () => {
    // 46, 45 (x9) e 26: o topo é a de 46, sozinha; as de 45 ficam sem o marcador.
    const lot = [46, ...Array(9).fill(45), 26].map((late, i) => ({
      id: `l${i}`,
      due: daysAgo(late + i * 0.01).toISOString(),
    }));
    const bandOf = queueBands(
      lot,
      (row) => row.id,
      (row) => row.due,
      now,
    );
    expect(lot.map(bandOf)).toEqual(['worst', ...Array(9).fill('late'), 'late']);
    // Cinco empatadas no topo (mais que WORST_COUNT): ninguém leva.
    const five = [45, 45.01, 45.02, 45.03, 45.04, 26].map((late, i) => ({
      id: `f${i}`,
      due: daysAgo(late).toISOString(),
    }));
    const fiveBand = queueBands(
      five,
      (row) => row.id,
      (row) => row.due,
      now,
    );
    expect(five.map(fiveBand)).toEqual(['late', 'late', 'late', 'late', 'late', 'late']);
    // Todas no mesmo dia: marcar todas não separa nada.
    const same = [45, 45.01, 45.02, 45.03].map((late, i) => ({
      id: `s${i}`,
      due: daysAgo(late).toISOString(),
    }));
    const sameBand = queueBands(
      same,
      (row) => row.id,
      (row) => row.due,
      now,
    );
    expect(same.map(sameBand)).toEqual(['late', 'late', 'late', 'late']);
  });

  it('in a queue of up to WORST_COUNT items nobody gets the priority mark', () => {
    const rows = [40, 20, 1].map((late, i) => ({ id: `r${i}`, due: daysAgo(late).toISOString() }));
    const bandOf = queueBands(
      rows,
      (row) => row.id,
      (row) => row.due,
      now,
    );
    expect(rows.map(bandOf)).toEqual(['late', 'late', 'mild']);
  });

  it('summarizes the count and the oldest with the same day count as the rows', () => {
    expect(lateSummary(0, null, now)).toBe('');
    expect(lateSummary(2, null, now)).toBe('2 atrasadas');
    // Venceu às 23h de 13/12 em Brasília; agora são 9h de 15/12: 34 h corridas, mas 2 dias de
    // calendário, como a etiqueta da linha ("Atrasada há 2 dias").
    expect(lateSummary(1, '2026-12-14T02:00:00Z', now)).toBe(
      '1 atrasada, a mais atrasada há\u00a02\u00a0dias',
    );
    expect(lateSummary(13, daysAgo(40).toISOString(), now)).toBe(
      '13 atrasadas, a mais atrasada há\u00a040\u00a0dias',
    );
    expect(lateSummary(1, '2026-12-15T11:00:00Z', now)).toBe(
      '1 atrasada, a mais atrasada venceu hoje',
    );
  });

  it('says how long ago a past deadline expired, with the row day count', () => {
    expect(expiredText(null, now)).toBeNull();
    expect(expiredText(new Date(now.getTime() + 3_600_000).toISOString(), now)).toBeNull();
    // Mesma conta da etiqueta: 23h de 13/12 em Brasília, agora 9h de 15/12 → 2 dias.
    expect(expiredText('2026-12-14T02:00:00Z', now)).toBe('venceu há\u00a02\u00a0dias');
    expect(expiredText('2026-12-15T11:00:00Z', now)).toBe('venceu hoje');
  });

  it('says the size of the queue when not everything is late', () => {
    expect(lateSummary(3, daysAgo(40).toISOString(), now, { total: 13 })).toBe(
      '3 de 13 atrasadas, a mais atrasada há\u00a040\u00a0dias',
    );
    expect(lateSummary(1, daysAgo(40).toISOString(), now, { compact: true, total: 13 })).toBe(
      '1 de 13 atrasada, há\u00a040\u00a0dias',
    );
    // Tudo atrasado: o total não acrescenta nada.
    expect(lateSummary(13, null, now, { total: 13 })).toBe('13 atrasadas');
  });

  it('has a compact form to share the line with the station name', () => {
    expect(lateSummary(13, daysAgo(40).toISOString(), now, { compact: true })).toBe(
      '13 atrasadas, até\u00a040\u00a0dias',
    );
    expect(lateSummary(1, '2026-12-14T02:00:00Z', now, { compact: true })).toBe(
      '1 atrasada, há\u00a02\u00a0dias',
    );
    expect(lateSummary(1, '2026-12-15T11:00:00Z', now, { compact: true })).toBe(
      '1 atrasada, venceu hoje',
    );
    expect(lateSummary(2, '2026-12-15T11:00:00Z', now, { compact: true })).toBe(
      '2 atrasadas, venceram hoje',
    );
  });
});
