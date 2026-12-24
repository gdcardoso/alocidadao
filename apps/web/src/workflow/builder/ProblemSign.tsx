import { CircleAlert } from 'lucide-react';
import styles from './FlowBuilder.module.css';

/** Sinal de problema numa linha (índice e saídas): ícone e texto, não só cor. */
export function ProblemSign() {
  return (
    <span className={styles.rowProblem}>
      <CircleAlert size={13} aria-hidden="true" />
      Corrigir
    </span>
  );
}
