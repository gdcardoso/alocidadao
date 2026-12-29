import { ACTIVITY_ICON_OPTIONS, catalogNameKey, type IconGroup } from '@alocidadao/shared';
import { Search } from 'lucide-react';
import {
  createElement,
  useDeferredValue,
  useId,
  useRef,
  useState,
  type KeyboardEvent,
} from 'react';
import { categoryIconFor } from '../../ui/category-icons';
import styles from './IconPicker.module.css';

export interface IconPickerProps {
  value: string;
  onChange: (key: string) => void;
  /** Cor da categoria interna: o ícone aparece como no app. */
  iconGroup: IconGroup;
  disabled?: boolean;
  /** Id do rótulo visível do campo ("Ícone"). */
  labelledBy: string;
}

/** Quantos botões cabem na primeira linha da grade (as setas para cima e para baixo pulam isso). */
function columnsOf(grid: HTMLElement): number {
  const items = Array.from(grid.children) as HTMLElement[];
  const top = items[0]?.offsetTop;
  const sameRow = items.filter((item) => item.offsetTop === top).length;
  return Math.max(1, sameRow);
}

/**
 * Grade dos ícones da lista fixa (RF-09), com busca pelo nome. É um grupo de opções: uma parada
 * de Tab, setas para andar (e Home/End), Espaço ou Enter para escolher.
 */
export function IconPicker({ value, onChange, iconGroup, disabled, labelledBy }: IconPickerProps) {
  const id = useId();
  const gridRef = useRef<HTMLDivElement>(null);
  const [search, setSearch] = useState('');
  const key = catalogNameKey(useDeferredValue(search));
  const options = ACTIVITY_ICON_OPTIONS.filter(
    (option) => key === '' || catalogNameKey(option.label).includes(key),
  );
  const selected = ACTIVITY_ICON_OPTIONS.find((option) => option.key === value);
  // A parada de Tab é o escolhido; fora da busca, o primeiro da lista.
  const focusKey = options.some((option) => option.key === value) ? value : options[0]?.key;

  function move(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    const grid = gridRef.current;
    if (!grid) return;
    const columns = columnsOf(grid);
    const last = options.length - 1;
    const target = {
      ArrowRight: Math.min(last, index + 1),
      ArrowLeft: Math.max(0, index - 1),
      ArrowDown: Math.min(last, index + columns),
      ArrowUp: Math.max(0, index - columns),
      Home: 0,
      End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    const option = options[target];
    if (!option) return;
    onChange(option.key);
    (grid.children[target] as HTMLElement | undefined)?.focus();
  }

  return (
    <div className={styles.picker}>
      <div className={styles.top}>
        <p className={styles.current} aria-live="polite">
          {selected ? (
            <>
              Escolhido: <strong>{selected.label}</strong>
            </>
          ) : (
            'Nenhum ícone escolhido.'
          )}
        </p>
        <div className={styles.search}>
          <Search size={16} aria-hidden="true" className={styles.searchIcon} />
          <input
            type="search"
            aria-label="Buscar ícone"
            placeholder="Buscar ícone"
            className={styles.searchInput}
            value={search}
            disabled={disabled}
            onChange={(event) => setSearch(event.target.value)}
          />
        </div>
      </div>
      {options.length === 0 ? (
        <p className={styles.empty}>Nenhum ícone com “{search.trim()}”.</p>
      ) : (
        <div
          ref={gridRef}
          role="radiogroup"
          aria-labelledby={labelledBy}
          aria-describedby={`${id}-help`}
          className={styles.grid}
        >
          {options.map((option, index) => {
            const checked = option.key === value;
            return (
              <button
                key={option.key}
                type="button"
                role="radio"
                aria-checked={checked}
                aria-label={option.label}
                title={option.label}
                tabIndex={option.key === focusKey ? 0 : -1}
                disabled={disabled}
                className={`${styles.option} ${styles[iconGroup]} ${checked ? styles.checked : ''}`}
                onClick={() => onChange(option.key)}
                onKeyDown={(event) => move(event, index)}
              >
                {createElement(categoryIconFor(option.key), { size: 20, 'aria-hidden': true })}
              </button>
            );
          })}
        </div>
      )}
      <p id={`${id}-help`} className={styles.help}>
        A cor vem da categoria interna. Use as setas para andar pela grade.
      </p>
    </div>
  );
}
