import type { QueueSort, QueueSortChoice } from '@alocidadao/shared';
import { ArrowDown, ArrowUp, ArrowUpDown } from 'lucide-react';
import styles from './SortHeader.module.css';

export interface SortHeaderProps {
  /** Título visível da coluna, como "Prazo". */
  label: string;
  /** Nome da ordem no rótulo do botão: "Ordenar por prazo". */
  sortName: string;
  column: QueueSort;
  choice: QueueSortChoice;
  onSort: (column: QueueSort) => void;
}

/**
 * Título de coluna ordenável (#49): um botão com a seta à direita. ↓ ou ↑ na coluna ativa, ↕
 * discreto nas outras. A direção vai para o leitor de tela pelo `aria-sort` do `<th>`.
 */
export function SortHeader({ label, sortName, column, choice, onSort }: SortHeaderProps) {
  const active = choice.sort === column;
  const Arrow = !active ? ArrowUpDown : choice.order === 'asc' ? ArrowUp : ArrowDown;
  return (
    <button
      type="button"
      className={`${styles.button} ${active ? styles.active : ''}`}
      // O nome acessível contém o texto à vista (WCAG 2.5.3): "Ocorrência, ordenar por abertura".
      aria-label={
        label.toLowerCase() === sortName
          ? `Ordenar por ${sortName}`
          : `${label}, ordenar por ${sortName}`
      }
      onClick={() => onSort(column)}
    >
      {label}
      <Arrow size={14} aria-hidden="true" className={active ? undefined : styles.neutral} />
    </button>
  );
}
