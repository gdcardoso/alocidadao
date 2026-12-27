import { ChevronDown, Search } from 'lucide-react';
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent } from 'react';
import { filterOptions } from './search-filter';
import styles from './SearchFilter.module.css';

export interface SearchFilterOption {
  value: string;
  label: string;
  /** Número à direita (ocorrências abertas no bairro) e o que ele quer dizer, para o leitor. */
  hint?: { text: string; label: string };
}

export interface SearchFilterProps {
  /** Nome do filtro, na pílula ("Bairro: todos") e no campo de busca. */
  name: string;
  valueLabel: string;
  value: string;
  /** A primeira ("todos") e as `pinnedLast` ficam fora da busca: à vista com o campo vazio. */
  options: SearchFilterOption[];
  /** Quantas opções do fim ficam presas embaixo (ex.: "Sem bairro"). */
  pinnedLast?: number;
  onChange: (value: string) => void;
}

/**
 * Filtro com busca para listas longas (A291: 687 bairros num `<select>` sem busca). A mesma
 * pílula "Nome: valor" dos outros filtros; abre um campo de busca (`role="combobox"`) com a lista
 * embaixo. A busca ignora acento e caixa e acha o trecho em qualquer palavra ("agua branca" acha
 * "Bairro Água Branca"), com quem começa pelo trecho na frente. Setas andam, Enter escolhe, Esc
 * fecha sem mudar.
 */
export function SearchFilter({
  name,
  valueLabel,
  value,
  options,
  pinnedLast = 0,
  onChange,
}: SearchFilterProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [position, setPosition] = useState<{ top: number; left: number } | null>(null);
  const rootRef = useRef<HTMLSpanElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLUListElement>(null);
  const listId = useId();
  const optionId = useId();

  const [first, ...rest] = options;
  const searchable = pinnedLast > 0 ? rest.slice(0, -pinnedLast) : rest;
  const pinned = pinnedLast > 0 ? rest.slice(-pinnedLast) : [];
  const matches = filterOptions(searchable, query);
  const visible = query.trim() ? matches : [...(first ? [first] : []), ...searchable, ...pinned];

  function openList() {
    setQuery('');
    setPosition(null);
    setActive(
      Math.max(
        0,
        options.findIndex((option) => option.value === value),
      ),
    );
    setOpen(true);
  }

  function close(returnFocus: boolean) {
    setOpen(false);
    if (returnFocus) buttonRef.current?.focus();
  }

  function choose(option: SearchFilterOption | undefined) {
    if (!option) return;
    close(true);
    if (option.value !== value) onChange(option.value);
  }

  // Posição fixa sob a pílula: a linha de filtros rola de lado no celular e cortaria a lista.
  useLayoutEffect(() => {
    if (!open) return;
    function place() {
      const rect = buttonRef.current?.getBoundingClientRect();
      if (!rect) return;
      const width = Math.min(300, window.innerWidth - 16);
      setPosition({
        top: rect.bottom + 4,
        left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
      });
    }
    place();
    window.addEventListener('resize', place);
    window.addEventListener('scroll', place, true);
    return () => {
      window.removeEventListener('resize', place);
      window.removeEventListener('scroll', place, true);
    };
  }, [open]);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  // A opção ativa fica à vista enquanto as setas andam.
  useLayoutEffect(() => {
    if (!open) return;
    listRef.current
      ?.querySelector<HTMLElement>(`[data-index="${active}"]`)
      ?.scrollIntoView?.({ block: 'nearest' });
  }, [open, active]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  function onInputKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
      event.preventDefault();
      const step = event.key === 'ArrowDown' ? 1 : -1;
      setActive((current) => Math.min(Math.max(current + step, 0), visible.length - 1));
    } else if (event.key === 'Enter') {
      event.preventDefault();
      choose(visible[active]);
    } else if (event.key === 'Escape') {
      event.preventDefault();
      event.stopPropagation();
      close(true);
    } else if (event.key === 'Tab') {
      close(false);
    }
  }

  return (
    <span ref={rootRef} className={styles.root} data-own-escape={open ? '' : undefined}>
      <button
        ref={buttonRef}
        type="button"
        className={styles.pill}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => (open ? close(false) : openList())}
      >
        {name}: {valueLabel}
        <ChevronDown size={16} aria-hidden />
      </button>
      {open ? (
        <div
          className={styles.popover}
          style={position ? { top: position.top, left: position.left } : { visibility: 'hidden' }}
        >
          <span className={styles.searchBox}>
            <Search size={16} aria-hidden />
            <input
              ref={inputRef}
              className={styles.search}
              role="combobox"
              aria-label={`Buscar ${name.toLowerCase()}`}
              aria-expanded
              aria-controls={listId}
              aria-autocomplete="list"
              aria-activedescendant={visible[active] ? `${optionId}-${active}` : undefined}
              placeholder={`Buscar ${name.toLowerCase()}`}
              value={query}
              onChange={(event) => {
                setQuery(event.target.value);
                setActive(0);
              }}
              onKeyDown={onInputKeyDown}
            />
          </span>
          <ul ref={listRef} id={listId} role="listbox" aria-label={name} className={styles.list}>
            {visible.length === 0 ? (
              <li className={styles.empty} role="presentation">
                Nenhum resultado para “{query.trim()}”.
              </li>
            ) : (
              visible.map((option, index) => (
                <li
                  key={option.value || '__all'}
                  id={`${optionId}-${index}`}
                  data-index={index}
                  role="option"
                  aria-selected={option.value === value}
                  data-active={index === active || undefined}
                  className={styles.option}
                  onMouseDown={(event) => event.preventDefault()}
                  onMouseEnter={() => setActive(index)}
                  onClick={() => choose(option)}
                  aria-label={option.hint ? `${option.label}, ${option.hint.label}` : undefined}
                >
                  <span className={styles.optionLabel}>{option.label}</span>
                  {option.hint ? (
                    <span className={styles.hint} aria-hidden="true">
                      {option.hint.text}
                    </span>
                  ) : null}
                </li>
              ))
            )}
          </ul>
          {query.trim() && matches.length > 0 ? (
            <p className={styles.count} aria-live="polite">
              {matches.length === 1 ? '1 resultado' : `${matches.length} resultados`}
            </p>
          ) : null}
        </div>
      ) : null}
    </span>
  );
}
