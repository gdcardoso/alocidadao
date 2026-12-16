import styles from './SkipLink.module.css';

/** Id do contêiner do conteúdo; o link de pulo leva o foco para ele. */
export const CONTENT_ID = 'conteudo';

/** Primeiro item do Tab: pula o menu e vai direto ao conteúdo. Só aparece com foco. */
export function SkipLink() {
  return (
    <a className={styles.link} href={`#${CONTENT_ID}`}>
      Pular para o conteúdo
    </a>
  );
}
