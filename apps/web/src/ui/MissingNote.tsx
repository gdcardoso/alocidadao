import { CircleAlert } from 'lucide-react';
import styles from './MissingNote.module.css';

/** O que falta, como atalho até o campo que resolve (rodapé das páginas). */
export function MissingLink({ text, onClick }: { text: string; onClick: () => void }) {
  return (
    <button type="button" className={styles.link} onClick={onClick}>
      <CircleAlert size={14} className={styles.icon} aria-hidden="true" />
      {text}
    </button>
  );
}

/** O que falta para confirmar, sob o campo que resolve (o id liga o aviso ao campo e ao botão). */
export function MissingNote({ id, text }: { id: string; text: string }) {
  return (
    <p id={id} className={styles.missing}>
      <CircleAlert size={14} className={styles.icon} aria-hidden="true" />
      {text}
    </p>
  );
}
