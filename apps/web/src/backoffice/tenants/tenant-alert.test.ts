import { describe, expect, it } from 'vitest';
import { tenantAlerts } from './tenant-alert';

const base = { lateReviewCount: 0, staleImpedimentCount: 0, activeCategoryCount: 9 };

describe('tenantAlerts', () => {
  it('lists every alert, review first, then impediment, then categories (A279)', () => {
    expect(
      tenantAlerts({ lateReviewCount: 5, staleImpedimentCount: 2, activeCategoryCount: 0 }),
    ).toEqual([
      { tone: 'warning', text: '5 aguardando revisão há mais de 1 dia' },
      { tone: 'warning', text: '2 impedimentos parados' },
      { tone: 'info', text: 'Sem categorias configuradas' },
    ]);
    expect(tenantAlerts({ ...base, staleImpedimentCount: 1 })).toEqual([
      { tone: 'warning', text: '1 impedimento parado' },
    ]);
    expect(tenantAlerts(base)).toEqual([]);
  });
});
