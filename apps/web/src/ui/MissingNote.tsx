import { CircleAlert } from 'lucide-react';
import styles from './MissingNote.module.css';

/**
 * O que falta, como atalho até o campo que resolve (rodapé das páginas). `quiet`: como no
 * `MissingNote`, o campo só vazio vem em cinza (sublinhado, ainda um atalho).
 */
export function MissingLink({
  text,
  onClick,
  quiet,
}: {
  text: string;
  onClick: () => void;
  quiet?: boolean;
}) {
  return (
    <button
      type="button"
      className={quiet ? `${styles.link} ${styles.quiet}` : styles.link}
      onClick={onClick}
    >
      <CircleAlert size={14} className={styles.icon} aria-hidden="true" />
      {text}
    </button>
  );
}

/**
 * O que falta para confirmar, sob o campo que resolve (o id liga o aviso ao campo e ao botão).
 * `quiet`: o campo só está vazio (o próximo passo, ao abrir o diálogo), em cinza; o âmbar fica
 * para o que foi preenchido e não serve (data passada, mesma data).
 */
export function MissingNote({ id, text, quiet }: { id: string; text: string; quiet?: boolean }) {
  return (
    <p id={id} className={quiet ? `${styles.missing} ${styles.quiet}` : styles.missing}>
      <CircleAlert size={14} className={styles.icon} aria-hidden="true" />
      {text}
    </p>
  );
}
