import { ArrowDown, ArrowUp, Trash2 } from 'lucide-react';
import styles from './EditorPage.module.css';

export interface ReorderButtonsProps {
  /** Nome do item nos rótulos: "Mover “Buraco” para cima". */
  name: string;
  index: number;
  count: number;
  onMove: (delta: -1 | 1) => void;
  onRemove?: () => void;
  removeLabel?: string;
  disabled?: boolean;
}

/**
 * Mover e remover por botões (WCAG 2.2, 2.5.7): o reordenar não depende de arrastar e funciona
 * pelo teclado. Depois de mover, o foco segue o botão (o item muda de lugar com ele).
 */
export function ReorderButtons({
  name,
  index,
  count,
  onMove,
  onRemove,
  removeLabel = 'Remover',
  disabled,
}: ReorderButtonsProps) {
  return (
    <span className={styles.reorder}>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`Mover “${name}” para cima`}
        title="Mover para cima"
        disabled={disabled || index === 0}
        onClick={() => onMove(-1)}
      >
        <ArrowUp size={16} aria-hidden="true" />
      </button>
      <button
        type="button"
        className={styles.iconButton}
        aria-label={`Mover “${name}” para baixo`}
        title="Mover para baixo"
        disabled={disabled || index === count - 1}
        onClick={() => onMove(1)}
      >
        <ArrowDown size={16} aria-hidden="true" />
      </button>
      {onRemove ? (
        <button
          type="button"
          className={styles.iconButton}
          aria-label={`${removeLabel} “${name}”`}
          title={removeLabel}
          disabled={disabled}
          onClick={onRemove}
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>
      ) : null}
    </span>
  );
}
