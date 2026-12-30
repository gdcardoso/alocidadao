import type { CategoryOption, Zone } from '@alocidadao/shared';

// Abas de zona da escolha do tipo (RF-29), sem nada nativo (testável em Node).

export const ZONE_LABELS: Record<Zone, string> = {
  urban: 'Zona Urbana',
  rural: 'Zona Rural',
};

/**
 * As abas aparecem só quando há tipos das duas zonas e pelo menos um é de uma zona só. Todos
 * de uma zona, ou todos nas duas, mostram a grade inteira sem abas.
 */
export function zoneTabs(categories: readonly CategoryOption[]): Zone[] | null {
  const urban = categories.some((c) => c.zones.includes('urban'));
  const rural = categories.some((c) => c.zones.includes('rural'));
  const single = categories.some((c) => c.zones.length === 1);
  return urban && rural && single ? ['urban', 'rural'] : null;
}

/** Os tipos da aba; sem abas (`zone` nulo), todos. Um tipo das duas zonas aparece nas duas. */
export function categoriesInZone(
  categories: readonly CategoryOption[],
  zone: Zone | null,
): CategoryOption[] {
  return zone ? categories.filter((c) => c.zones.includes(zone)) : [...categories];
}

/** A aba que abre: a do tipo já escolhido, ou a urbana. */
export function initialZone(
  tabs: readonly Zone[] | null,
  chosen: CategoryOption | null,
): Zone | null {
  if (!tabs) return null;
  if (chosen && !chosen.zones.includes('urban')) return 'rural';
  return 'urban';
}

/** Linhas da grade de atividades, com `columns` por linha (a última pode ficar incompleta). */
export function activityRows<T>(list: readonly T[], columns: number): T[][] {
  if (columns < 1)
    throw new RangeError(`activityRows: columns deve ser ao menos 1 (veio ${columns})`);
  const rows: T[][] = [];
  for (let i = 0; i < list.length; i += columns) rows.push(list.slice(i, i + columns));
  return rows;
}
