import { describe, expect, it } from 'vitest';
import { activityRows, categoriesInZone, initialZone, zoneTabs } from './zones';
import { categoryOption } from './test-category';

const urban = categoryOption({ id: 'u', name: 'Pavimentação', zones: ['urban'] });
const rural = categoryOption({ id: 'r', name: 'Estradas', zones: ['rural'] });
const both = categoryOption({ id: 'b', name: 'Ouvidoria', zones: ['urban', 'rural'] });

describe('abas de zona (RF-29)', () => {
  it('aparecem com tipos das duas zonas; o das duas zonas está nas duas abas', () => {
    const list = [urban, rural, both];
    expect(zoneTabs(list)).toEqual(['urban', 'rural']);
    expect(categoriesInZone(list, 'urban').map((c) => c.id)).toEqual(['u', 'b']);
    expect(categoriesInZone(list, 'rural').map((c) => c.id)).toEqual(['r', 'b']);
  });

  it('somem quando todos são de uma zona só, ou todos estão nas duas', () => {
    expect(zoneTabs([urban, categoryOption({ id: 'u2', zones: ['urban'] })])).toBeNull();
    expect(zoneTabs([rural])).toBeNull();
    expect(zoneTabs([both, categoryOption({ id: 'b2', zones: ['urban', 'rural'] })])).toBeNull();
    expect(zoneTabs([])).toBeNull();
    expect(categoriesInZone([urban, both], null)).toHaveLength(2);
  });

  it('abre na aba do tipo escolhido, ou na urbana', () => {
    const tabs = zoneTabs([urban, rural]);
    expect(initialZone(tabs, null)).toBe('urban');
    expect(initialZone(tabs, rural)).toBe('rural');
    expect(initialZone(tabs, both)).toBe('urban');
    expect(initialZone(null, rural)).toBeNull();
  });
});

describe('linhas da grade de atividades', () => {
  it('3 colunas, com a última linha incompleta', () => {
    expect(activityRows(['a', 'b', 'c', 'd'], 3)).toEqual([['a', 'b', 'c'], ['d']]);
  });

  it('2 colunas com fonte grande, e lista vazia sem linhas', () => {
    expect(activityRows(['a', 'b', 'c', 'd'], 2)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
    expect(activityRows([], 3)).toEqual([]);
  });

  it('recusa zero colunas, em vez de ficar em laço', () => {
    expect(() => activityRows(['a'], 0)).toThrow(RangeError);
  });
});
