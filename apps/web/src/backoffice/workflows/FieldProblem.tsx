import { CircleAlert } from 'lucide-react';
import styles from './WorkflowEditorPage.module.css';

/** Problema de um campo, logo abaixo dele (o campo aponta para cá por `aria-describedby`). */
export function FieldProblem({ id, message }: { id: string; message: string | undefined }) {
  if (!message) return null;
  return (
    <p id={id} className={styles.fieldProblem}>
      <CircleAlert size={13} aria-hidden="true" />
      {message}
    </p>
  );
}
