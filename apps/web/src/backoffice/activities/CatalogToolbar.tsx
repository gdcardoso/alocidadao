import { Search } from 'lucide-react';
import type { ReactNode } from 'react';
import styles from './ActivitiesPage.module.css';

export interface CatalogToolbarProps {
  searchLabel: string;
  search: string;
  onSearch: (value: string) => void;
  showDeleted: boolean;
  onShowDeleted: (value: boolean) => void;
  /** Filtros da aba (zona, categoria), entre a busca e "Mostrar excluídos". */
  children?: ReactNode;
}

/** Busca, filtros e "Mostrar excluídos" (RF-27), iguais nas quatro abas. */
export function CatalogToolbar({
  searchLabel,
  search,
  onSearch,
  showDeleted,
  onShowDeleted,
  children,
}: CatalogToolbarProps) {
  return (
    <div className={styles.toolbar}>
      <div className={styles.search}>
        <Search size={16} aria-hidden="true" className={styles.searchIcon} />
        <input
          type="search"
          aria-label={searchLabel}
          placeholder={searchLabel}
          className={styles.searchInput}
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </div>
      {children}
      <label className={styles.showDeleted}>
        <input
          type="checkbox"
          checked={showDeleted}
          onChange={(event) => onShowDeleted(event.target.checked)}
        />
        Mostrar excluídos
      </label>
    </div>
  );
}
