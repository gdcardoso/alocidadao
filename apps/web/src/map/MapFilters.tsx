import {
  DEADLINE_FILTERS,
  MAP_PERIODS,
  MAP_STATUS_FILTERS,
  NO_NEIGHBORHOOD,
  type DeadlineFilter,
  type MapStatusFilter,
} from '@alocidadao/shared';
import { ChevronDown } from 'lucide-react';
import { NO_NEIGHBORHOOD_LABEL, neighborhoodLabel } from '../ui/filter-summary';
import { SearchFilter } from './SearchFilter';
import {
  DEADLINE_FILTER_LABELS,
  periodLabel,
  STATUS_FILTER_LABELS,
  type MapQueryState,
} from './map-query';
import { useNeighborhoods } from './use-neighborhoods';
import styles from './MapPage.module.css';

export interface CategoryOption {
  id: string;
  name: string;
}

export interface MapFiltersProps {
  state: MapQueryState;
  /** Categorias do alcance, em ordem de nome. */
  categories: readonly CategoryOption[];
  /** Bairros da prefeitura; vazio esconde o filtro. */
  neighborhoods: readonly string[];
  onChange: (patch: Partial<MapQueryState>) => void;
  onClear: () => void;
  /** Algum filtro fora do padrão: só então aparece "Limpar filtros". */
  active: boolean;
}

interface FilterSelectProps {
  name: string;
  valueLabel: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
}

/**
 * Filtro "Nome: valor" do Pencil (32, raio 8). O `select` nativo fica invisível por cima
 * da pílula: o navegador cuida da lista e do teclado.
 */
export function FilterSelect({ name, valueLabel, value, options, onChange }: FilterSelectProps) {
  return (
    <span className={styles.filter}>
      <span aria-hidden="true" className={styles.filterText}>
        {name}: {valueLabel}
      </span>
      <ChevronDown size={16} aria-hidden="true" className={styles.filterChevron} />
      <select
        aria-label={name}
        className={styles.filterSelect}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {options.map((option) => (
          <option key={option.value} value={option.value}>
            {option.label}
          </option>
        ))}
      </select>
    </span>
  );
}

const ALL = 'todas';
const ALL_DEADLINES = 'todos';
// Vazio não colide com nenhum nome de bairro.
const ALL_NEIGHBORHOODS = '';

interface NeighborhoodFilterProps {
  neighborhoods: readonly string[];
  value: string | null;
  onChange: (value: string | null) => void;
}

/**
 * Filtro "Bairro: todos", com busca (são centenas de bairros, A291) e "Sem bairro" por último.
 * Quem usa só o mostra se houver bairros.
 */
export function NeighborhoodFilter({ neighborhoods, value, onChange }: NeighborhoodFilterProps) {
  // Os bairros com ocorrência aberta vêm primeiro, com o número ao lado: são onde há o que ver
  // (A329). Os outros seguem em ordem alfabética, para quem procura um bairro pelo nome.
  const { openCounts } = useNeighborhoods();
  const withOpen = neighborhoods.filter((name) => (openCounts[name] ?? 0) > 0);
  const without = neighborhoods.filter((name) => !((openCounts[name] ?? 0) > 0));
  const option = (name: string) => {
    const n = openCounts[name] ?? 0;
    return {
      value: name,
      label: name,
      ...(n > 0
        ? {
            hint: {
              text: String(n),
              label: n === 1 ? '1 ocorrência aberta' : `${n} ocorrências abertas`,
            },
          }
        : {}),
    };
  };
  return (
    <SearchFilter
      pinnedLast={1}
      name="Bairro"
      valueLabel={value === null ? 'todos' : neighborhoodLabel(value)}
      value={value ?? ALL_NEIGHBORHOODS}
      options={[
        { value: ALL_NEIGHBORHOODS, label: 'todos' },
        ...withOpen.map(option),
        ...without.map(option),
        { value: NO_NEIGHBORHOOD, label: NO_NEIGHBORHOOD_LABEL },
      ]}
      onChange={(next) => onChange(next === ALL_NEIGHBORHOODS ? null : next)}
    />
  );
}

/**
 * "Limpar filtros" na ponta da linha de filtros, só com algum filtro ativo: o mesmo botão no
 * Mapa, em Minha fila, em Em atendimento e em Todos os relatos.
 */
export function ClearFiltersButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" className={styles.clear} onClick={onClick}>
      Limpar filtros
    </button>
  );
}

export function MapFilters({
  state,
  categories,
  neighborhoods,
  onChange,
  onClear,
  active,
}: MapFiltersProps) {
  const categoryName = categories.find((item) => item.id === state.categoryId)?.name;
  return (
    <>
      <FilterSelect
        name="Status"
        // Fechada, a pílula diz o recorte em poucas palavras, com as palavras das opções ("em
        // aberto" não é nenhuma situação do painel, A342); a lista traz o texto inteiro.
        valueLabel={
          state.status === 'open_and_in_progress'
            ? 'triagem e atendimento'
            : STATUS_FILTER_LABELS[state.status]
        }
        value={state.status}
        options={MAP_STATUS_FILTERS.map((status) => ({
          value: status,
          label: STATUS_FILTER_LABELS[status],
        }))}
        onChange={(value) => onChange({ status: value as MapStatusFilter })}
      />
      <FilterSelect
        name="Prazo"
        valueLabel={state.deadline ? DEADLINE_FILTER_LABELS[state.deadline].toLowerCase() : 'todos'}
        value={state.deadline ?? ALL_DEADLINES}
        options={[
          { value: ALL_DEADLINES, label: 'todos' },
          ...DEADLINE_FILTERS.map((deadline) => ({
            value: deadline,
            label: DEADLINE_FILTER_LABELS[deadline],
          })),
        ]}
        onChange={(value) =>
          onChange({ deadline: value === ALL_DEADLINES ? null : (value as DeadlineFilter) })
        }
      />
      <FilterSelect
        name="Categoria"
        valueLabel={state.categoryId ? (categoryName ?? '…') : ALL}
        value={state.categoryId ?? ALL}
        options={[
          { value: ALL, label: ALL },
          ...categories.map((item) => ({ value: item.id, label: item.name })),
          // Categoria da URL que ainda não chegou na lista.
          ...(state.categoryId && !categoryName ? [{ value: state.categoryId, label: '…' }] : []),
        ]}
        onChange={(value) => onChange({ categoryId: value === ALL ? null : value })}
      />
      {neighborhoods.length > 0 ? (
        <NeighborhoodFilter
          neighborhoods={neighborhoods}
          value={state.neighborhood}
          onChange={(neighborhood) => onChange({ neighborhood })}
        />
      ) : null}
      <FilterSelect
        name="Período"
        valueLabel={periodLabel(state.days)}
        value={String(state.days)}
        options={MAP_PERIODS.map((days) => ({ value: String(days), label: periodLabel(days) }))}
        onChange={(value) => {
          // `find` não serve: o período "todo" é `null`.
          const index = MAP_PERIODS.findIndex((days) => String(days) === value);
          if (index >= 0) onChange({ days: MAP_PERIODS[index] });
        }}
      />
      {active ? <ClearFiltersButton onClick={onClear} /> : null}
    </>
  );
}
