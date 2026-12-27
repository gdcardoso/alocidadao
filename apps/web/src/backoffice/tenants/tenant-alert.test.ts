import { describe, expect, it } from 'vitest';
import { lateSummary } from '../../ui/late-band';
import { tenantAlerts } from './tenant-alert';

const now = new Date('2026-12-26T12:00:00-03:00');
const base = { lateCount: 0, oldestDueAt: null, staleImpedimentCount: 0, activeCategoryCount: 9 };

describe('tenantAlerts', () => {
  it('lists every alert, late first, then impediment, then categories (A279, A322)', () => {
    const oldestDueAt = '2026-11-04T12:00:00-03:00';
    expect(
      tenantAlerts(
        { lateCount: 15, oldestDueAt, staleImpedimentCount: 2, activeCategoryCount: 0 },
        now,
      ),
    ).toEqual([
      { tone: 'warning', text: lateSummary(15, oldestDueAt, now) },
      { tone: 'warning', text: '2 impedidas há mais de 1 dia' },
      { tone: 'info', text: 'Sem categorias configuradas' },
    ]);
    expect(lateSummary(15, oldestDueAt, now)).toMatch(/^15 atrasadas/);
    expect(tenantAlerts({ ...base, staleImpedimentCount: 1 }, now)).toEqual([
      { tone: 'warning', text: '1 impedida há mais de 1 dia' },
    ]);
    expect(tenantAlerts(base, now)).toEqual([]);
  });
});
