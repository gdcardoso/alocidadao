import type { DepartmentRow } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { selectableDepartments } from './selectable-departments';

const row = (id: string, name: string, active: boolean): DepartmentRow => ({
  id,
  name,
  kind: 'regular',
  active,
  description: null,
  categoryCount: 0,
  teamCount: 0,
  managerCount: 0,
});

describe('selectableDepartments', () => {
  const items = [row('a', 'Obras', true), row('b', 'Turismo', false), row('c', 'Saúde', true)];

  it('oferece só as secretarias ligadas', () => {
    expect(selectableDepartments(items).map((d) => d.name)).toEqual(['Obras', 'Saúde']);
    expect(selectableDepartments(undefined)).toEqual([]);
  });

  it('mantém a desligada que o item já usa, marcada', () => {
    expect(selectableDepartments(items, ['b']).map((d) => d.name)).toEqual([
      'Obras',
      'Turismo (desligada)',
      'Saúde',
    ]);
  });
});
