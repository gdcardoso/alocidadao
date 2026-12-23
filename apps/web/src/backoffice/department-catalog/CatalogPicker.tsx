import { departmentNameKey, type CatalogEntry } from '@alocidadao/shared';
import { useDeferredValue, useId, useMemo, useState, type ReactNode } from 'react';
import { selectedCountLabel } from './catalog-labels';
import styles from './CatalogPicker.module.css';

export interface CatalogPickerProps {
  /** Título do grupo (lido pelo leitor de tela como nome da lista). */
  label: string;
  /** Entradas do catálogo; as desativadas não aparecem para escolha. */
  entries: readonly CatalogEntry[];
  /** Marcadas pela pessoa (sem as travadas). */
  selected: ReadonlySet<string>;
  onChange: (next: Set<string>) => void;
  /** Marcadas e travadas, com o motivo (ex.: "Usada pelas categorias padrão"). */
  locked?: ReadonlyMap<string, string>;
  /** Fora da lista (ex.: as que a prefeitura já usa). */
  hidden?: ReadonlySet<string>;
  /**
   * O que mostrar quando a busca não acha nada, com o texto buscado (ex.: oferecer criar uma
   * secretaria nova com esse nome). Sem ela, só a frase de "nenhuma encontrada".
   */
  renderNoMatch?: (query: string) => ReactNode;
}

/**
 * Lista do catálogo com busca e marcação múltipla. A busca filtra enquanto se digita sem tirar o
 * foco do campo (ignora maiúsculas, acentos e espaços); o contador é anunciado com educação ao
 * leitor de tela. Itens travados ficam marcados, sem poder desmarcar, com o motivo à vista.
 */
export function CatalogPicker({
  label,
  entries,
  selected,
  onChange,
  locked,
  hidden,
  renderNoMatch,
}: CatalogPickerProps) {
  const id = useId();
  const [query, setQuery] = useState('');
  const deferredQuery = useDeferredValue(query);

  const available = useMemo(
    () =>
      entries
        .filter((entry) => entry.active && !hidden?.has(entry.id))
        .map((entry) => ({ entry, key: departmentNameKey(entry.name) })),
    [entries, hidden],
  );
  const queryKey = departmentNameKey(deferredQuery);
  const visible = queryKey ? available.filter((item) => item.key.includes(queryKey)) : available;

  const lockedCount = available.filter((item) => locked?.has(item.entry.id)).length;
  const chosenCount = available.filter(
    (item) => selected.has(item.entry.id) && !locked?.has(item.entry.id),
  ).length;

  function toggle(entryId: string, checked: boolean) {
    const next = new Set(selected);
    if (checked) next.add(entryId);
    else next.delete(entryId);
    onChange(next);
  }

  return (
    <div role="group" aria-labelledby={`${id}-label`} className={styles.picker}>
      <div className={styles.top}>
        <span id={`${id}-label`} className={styles.label}>
          {label}
        </span>
        <span className={styles.count} aria-live="polite">
          {selectedCountLabel(chosenCount + lockedCount)}
        </span>
      </div>
      <input
        type="search"
        className={styles.search}
        placeholder="Buscar secretaria"
        aria-label={`Buscar em ${label}`}
        aria-controls={`${id}-list`}
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />
      {/* Região sempre presente: o leitor de tela anuncia quando a frase aparece. */}
      <div role="status" className={styles.empty}>
        {available.length === 0 ? (
          <p>Não há outra secretaria ativa no catálogo para escolher.</p>
        ) : visible.length === 0 ? (
          <p>Nenhuma secretaria encontrada para “{query.trim()}”.</p>
        ) : null}
      </div>
      {available.length > 0 && visible.length === 0 && renderNoMatch
        ? renderNoMatch(query.trim())
        : null}
      <ul id={`${id}-list`} className={styles.list} hidden={visible.length === 0}>
        {visible.map(({ entry }) => {
          const reason = locked?.get(entry.id);
          const describedBy = [
            entry.description ? `${id}-${entry.id}-desc` : null,
            reason ? `${id}-${entry.id}-reason` : null,
          ]
            .filter(Boolean)
            .join(' ');
          return (
            <li key={entry.id}>
              <label className={`${styles.item} ${reason ? styles.locked : ''}`}>
                <input
                  type="checkbox"
                  className={styles.box}
                  checked={reason !== undefined || selected.has(entry.id)}
                  // Travada continua no Tab (aria-disabled), para o motivo ser ouvido.
                  aria-disabled={reason !== undefined || undefined}
                  aria-labelledby={`${id}-${entry.id}-name`}
                  aria-describedby={describedBy || undefined}
                  onChange={(event) => {
                    if (reason === undefined) toggle(entry.id, event.target.checked);
                  }}
                />
                <span className={styles.text}>
                  <span id={`${id}-${entry.id}-name`} className={styles.name}>
                    {entry.name}
                  </span>
                  {entry.description ? (
                    <span id={`${id}-${entry.id}-desc`} className={styles.desc}>
                      {entry.description}
                    </span>
                  ) : null}
                  {reason ? (
                    <span id={`${id}-${entry.id}-reason`} className={styles.reason}>
                      {reason}
                    </span>
                  ) : null}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
