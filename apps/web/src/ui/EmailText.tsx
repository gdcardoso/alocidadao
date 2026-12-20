import styles from './EmailText.module.css';

/**
 * E-mail numa célula estreita: se não couber, quebra antes do "@" ("agente.demo" /
 * "@alocidadao.dev"), não no meio de uma palavra como fazia a regra geral da tabela.
 */
export function EmailText({ email }: { email: string }) {
  const at = email.indexOf('@');
  if (at <= 0) return <span className={styles.email}>{email}</span>;
  return (
    <span className={styles.email}>
      {email.slice(0, at)}
      <wbr />
      {email.slice(at)}
    </span>
  );
}
