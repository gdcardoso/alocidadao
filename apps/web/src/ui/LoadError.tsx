import { Button } from './Button';
import styles from './LoadError.module.css';

interface LoadErrorProps {
  message: string;
  /** Refaz a busca que falhou (o `refetch` da consulta). */
  onRetry: () => void;
}

/**
 * Falha ao carregar uma lista: a mensagem e, embaixo, "Tentar de novo", o mesmo par do shell e
 * dos diálogos. Sem o botão, o único jeito de tentar era recarregar a página.
 */
export function LoadError({ message, onRetry }: LoadErrorProps) {
  return (
    <div className={styles.error} role="alert">
      <p className={styles.message}>{message}</p>
      <Button variant="secondary" size="sm" onClick={onRetry}>
        Tentar de novo
      </Button>
    </div>
  );
}
