import { PANEL_OCCURRENCE_STATUS_LABELS, type PanelSearchResult } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { Search } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Badge } from '../ui/Badge';
import { statusTone } from '../ui/status-tone';
import { isSearchable } from './map-query';
import { addressOnlyNote, emptySearchText } from './search-text';
import styles from './MapPage.module.css';

const DEBOUNCE_MS = 300;

function resultLabel(item: PanelSearchResult): string {
  // O relato cancelado é achado pelo protocolo; o selo é o da ocorrência, que pode seguir aberta
  // com outros relatos. Com a ocorrência cancelada, o selo já diz.
  const cancelledOnly = item.requestCancelled && item.status !== 'cancelled';
  const protocol = cancelledOnly ? `${item.protocol} (relato cancelado)` : item.protocol;
  return [protocol, item.categoryName, item.address].filter(Boolean).join(' · ');
}

export interface SearchBoxProps {
  onSelect: (item: PanelSearchResult) => void;
}

/** Busca de endereço ou protocolo (300x40), com até 10 resultados embaixo. */
export function SearchBox({ onSelect }: SearchBoxProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const listId = useId();
  const [text, setText] = useState('');
  const [term, setTerm] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);

  useEffect(() => {
    const timer = setTimeout(() => setTerm(text.trim()), DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [text]);

  const enabled = isSearchable(term);
  const query = useQuery({
    queryKey: ['panel', 'search', tenantId, term],
    queryFn: () => session.withAuth(() => api.panelSearch(tenantId, term)),
    enabled,
    staleTime: 30_000,
  });
  const items = enabled ? (query.data?.items ?? []) : [];
  const showList = open && enabled && query.isSuccess;
  const empty = emptySearchText(term);
  const note = addressOnlyNote(
    term,
    items.map((item) => item.protocol),
  );
  // O que a lista mostra, dito ao leitor de tela quando chega.
  const announcement = !showList
    ? ''
    : items.length === 0
      ? empty.title
      : [note, items.length === 1 ? '1 resultado.' : `${items.length} resultados.`]
          .filter(Boolean)
          .join(' ');

  function choose(item: PanelSearchResult) {
    onSelect(item);
    setOpen(false);
    setActive(-1);
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLInputElement>) {
    if (event.key === 'Escape') {
      // Como no padrão de combobox: o primeiro Esc fecha a lista e guarda o texto (o campo de
      // busca do navegador o apagaria); com a lista fechada, o Esc apaga.
      if (showList) {
        event.preventDefault();
        setOpen(false);
        setActive(-1);
      } else {
        setText('');
      }
      return;
    }
    // Lista fechada pelo Esc, com texto: a seta a reabre, como no padrão de combobox.
    if (!showList && (event.key === 'ArrowDown' || event.key === 'ArrowUp') && text.trim()) {
      event.preventDefault();
      setOpen(true);
      return;
    }
    if (!showList || items.length === 0) return;
    if (event.key === 'ArrowDown') {
      event.preventDefault();
      setActive((index) => (index + 1) % items.length);
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      setActive((index) => (index <= 0 ? items.length - 1 : index - 1));
    } else if (event.key === 'Enter') {
      const item = items[active] ?? items[0];
      if (item) choose(item);
    }
  }

  return (
    <div className={styles.search}>
      <div className={styles.searchBox}>
        <Search size={16} aria-hidden="true" className={styles.searchIcon} />
        <input
          type="search"
          role="combobox"
          aria-label="Buscar endereço ou protocolo"
          aria-expanded={showList && items.length > 0}
          // Sem lista na tela, não aponta para um id que não existe.
          aria-controls={showList && items.length > 0 ? listId : undefined}
          aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
          placeholder="Buscar endereço ou protocolo"
          className={styles.searchInput}
          value={text}
          onChange={(event) => {
            setText(event.target.value);
            setOpen(true);
            setActive(-1);
          }}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onKeyDown={onKeyDown}
        />
      </div>
      <span role="status" className={styles.srOnly}>
        {announcement}
      </span>
      {showList ? (
        <div className={styles.searchResults}>
          {items.length === 0 ? (
            <p className={styles.searchEmpty}>
              {empty.title}
              <span className={styles.searchEmptyHelp}>{empty.help}</span>
            </p>
          ) : (
            <>
              {note ? <p className={styles.searchNote}>{note}</p> : null}
              <ul id={listId} role="listbox" aria-label="Resultados" className={styles.searchList}>
                {items.map((item, index) => (
                  <li
                    key={item.occurrenceId + item.protocol}
                    id={`${listId}-${index}`}
                    role="option"
                    aria-selected={index === active}
                    className={styles.searchResult}
                    // Antes do blur do campo, para o clique valer.
                    onMouseDown={(event) => {
                      event.preventDefault();
                      choose(item);
                    }}
                  >
                    <span className={styles.searchResultText}>{resultLabel(item)}</span>
                    <Badge tone={statusTone(item.status)}>
                      {PANEL_OCCURRENCE_STATUS_LABELS[item.status]}
                    </Badge>
                  </li>
                ))}
              </ul>
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
