import { AlarmClock, ArrowUp } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LateBand } from './late-band';
import styles from './LateText.module.css';

export interface LateTextProps {
  band: LateBand;
  children: ReactNode;
}

/**
 * Tempo ou prazo numa linha de fila. Atrasada leva sempre o alarme âmbar e "(atrasada)" para
 * leitor de tela: a cor nunca é o único sinal. O texto fica âmbar forte no atraso grave (mais de
 * `SEVERE_LATE_DAYS` dias) e nas que mais passaram do prazo na fila (`worst`), que ganham também
 * o marcador "Mais atrasada" (texto, não outra cor); no atraso leve, o texto fica neutro.
 */
export function LateText({ band, children }: LateTextProps) {
  if (band === 'none') {
    return (
      <span className={styles.text} data-late="false">
        {children}
      </span>
    );
  }
  return (
    <span className={styles.wrap}>
      <span className={styles.text} data-late="true" data-band={band}>
        <AlarmClock size={14} aria-hidden="true" />
        {children}
        <span className={styles.srOnly}> (atrasada)</span>
      </span>
      {band === 'worst' ? (
        // Relativo à fila aberta: a dica diz isso, para ninguém ler como prioridade definida.
        <span className={styles.priority} title="Entre as que mais passaram do prazo nesta lista">
          <ArrowUp size={12} aria-hidden="true" />
          Mais atrasada
        </span>
      ) : null}
    </span>
  );
}
