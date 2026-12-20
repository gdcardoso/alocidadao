import { describe, expect, it } from 'vitest';
import { lateBand, lateSummary, queueBands, SEVERE_LATE_DAYS, WORST_COUNT } from './late-band';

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

  it('ties in whole days with the third get the mark too; all tied, nobody does', () => {
    // 45, 45, 45, 45, 45 e 44 dias (horas diferentes): o corte é na 3ª, em dias inteiros, então
    // as cinco de 45 levam o marcador e a de 44, não.
    const tied = [45, 45.2, 45.4, 45.6, 45.1, 44].map((late, i) => ({
      id: `t${i}`,
      due: daysAgo(late).toISOString(),
    }));
    const bandOf = queueBands(
      tied,
      (row) => row.id,
      (row) => row.due,
      now,
    );
    expect(tied.map(bandOf)).toEqual(['worst', 'worst', 'worst', 'worst', 'worst', 'late']);
    // Todas no mesmo dia: marcar todas não separa nada.
    const same = [45, 45.2, 45.4, 45.6].map((late, i) => ({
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
      '1 atrasada, a mais atrasada há 2 dias',
    );
    expect(lateSummary(13, daysAgo(40).toISOString(), now)).toBe(
      '13 atrasadas, a mais atrasada há 40 dias',
    );
    expect(lateSummary(1, '2026-12-15T11:00:00Z', now)).toBe(
      '1 atrasada, a mais atrasada venceu hoje',
    );
  });
});
