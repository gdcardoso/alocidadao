import { AlarmClock } from 'lucide-react';
import type { ReactNode } from 'react';
import type { LateBand } from './late-band';
import styles from './LateText.module.css';

export interface LateTextProps {
  band: LateBand;
  children: ReactNode;
}

/**
 * Tempo ou prazo numa linha de fila. Atrasado ganha o alarme e a cor da faixa (âmbar até 7 dias
 * além do prazo, vermelho depois), e o leitor de tela ouve "(atrasada)": a cor nunca é o único
 * sinal.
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
    <span className={styles.text} data-late="true" data-band={band}>
      <AlarmClock size={14} aria-hidden="true" />
      {children}
      <span className={styles.srOnly}> (atrasada)</span>
    </span>
  );
}
