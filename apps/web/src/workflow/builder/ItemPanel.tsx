import { CircleAlert, X } from 'lucide-react';
import { useId, type KeyboardEvent, type ReactNode } from 'react';
import { Button } from '../../ui/Button';
import styles from './FlowBuilder.module.css';
import type { GraphProblem } from './problems';

export interface ItemPanelProps {
  /** "Etapa" ou "Transição", acima do título. */
  kindLabel: string;
  title: string;
  /** Problemas do item aberto, no topo do painel. */
  problems: readonly GraphProblem[];
  /** Duplicar, Remover, Voltar para…: só os que valem para o item e o modo. */
  actions?: ReactNode;
  onClose: () => void;
  /** Esc não fecha enquanto um diálogo do painel está aberto. */
  escapeDisabled?: boolean;
  children: ReactNode;
}

/**
 * Painel do item aberto (etapa ou transição), ao lado do diagrama. Recebe o foco ao abrir
 * (o montador cuida disso) e fecha por Fechar ou Esc.
 */
export function ItemPanel({
  kindLabel,
  title,
  problems,
  actions,
  onClose,
  escapeDisabled = false,
  children,
}: ItemPanelProps) {
  const titleId = useId();
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'Escape' || escapeDisabled || event.defaultPrevented) return;
    event.preventDefault();
    onClose();
  };

  return (
    <section className={styles.panel} aria-labelledby={titleId} onKeyDown={onKeyDown}>
      <div className={styles.panelHeader}>
        <div>
          <span className={styles.panelKind}>{kindLabel}</span>
          <h3 id={titleId} className={styles.panelTitle} tabIndex={-1} data-panel-title="">
            {title}
          </h3>
        </div>
        <Button variant="secondary" size="sm" onClick={onClose}>
          <X size={16} aria-hidden="true" />
          Fechar
        </Button>
      </div>
      {problems.length > 0 ? (
        <ul className={styles.problems} aria-label="Problemas deste item">
          {problems.map((problem, index) => (
            <li key={`${index}-${problem.message}`}>
              <CircleAlert size={15} aria-hidden="true" />
              <span>{problem.message}</span>
            </li>
          ))}
        </ul>
      ) : null}
      {actions ? <div className={styles.panelActions}>{actions}</div> : null}
      {children}
    </section>
  );
}
