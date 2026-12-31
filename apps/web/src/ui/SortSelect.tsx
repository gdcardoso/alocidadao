import type { QueueSort, QueueSortChoice } from '@alocidadao/shared';
import { parseQueueSortOption, queueSortLabel, queueSortOptions } from '../lists/queue-sort';
import { FilterSelect } from '../map/MapFilters';

export interface SortSelectProps {
  allowed: readonly QueueSort[];
  choice: QueueSortChoice;
  onChange: (choice: QueueSortChoice) => void;
}

/**
 * "Ordenar por: abertura mais recente" (#49), para as filas de cartões (Revisão, Impedimentos),
 * que não têm títulos de coluna. Mesmo visual dos filtros do painel.
 */
export function SortSelect({ allowed, choice, onChange }: SortSelectProps) {
  return (
    <FilterSelect
      name="Ordenar por"
      valueLabel={queueSortLabel(choice)}
      value={`${choice.sort}-${choice.order}`}
      options={queueSortOptions(allowed)}
      onChange={(value) => onChange(parseQueueSortOption(value))}
    />
  );
}
