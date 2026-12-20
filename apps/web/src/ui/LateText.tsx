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
/** "há 45 dias" não se parte no fim da linha: o número fica com a palavra. */
function keepTogether(children: ReactNode): ReactNode {
  return typeof children === 'string'
    ? children.replace(/(há|em) (\d+) (dias?)/g, '$1\u00a0$2\u00a0$3')
    : children;
}

export function LateText({ band, children }: LateTextProps) {
  const content = keepTogether(children);
  if (band === 'none') {
    return (
      <span className={styles.text} data-late="false">
        {content}
      </span>
    );
  }
  return (
    <span className={styles.wrap}>
      <span className={styles.text} data-late="true" data-band={band}>
        <AlarmClock size={14} aria-hidden="true" />
        {content}
        {/* Leitor de tela: uma frase só, sem repetir "atrasada" quando há o marcador. */}
        <span className={styles.srOnly}>
          {band === 'worst' ? ' (entre as mais atrasadas desta lista)' : ' (atrasada)'}
        </span>
      </span>
      {band === 'worst' ? (
        // Visual: o texto já dito acima para leitor de tela fica fora da árvore de acessibilidade.
        // O resumo da fila ("a mais atrasada há N dias") usa a mesma palavra.
        <span className={styles.priority} aria-hidden="true">
          <ArrowUp size={12} aria-hidden="true" />
          Mais atrasada
        </span>
      ) : null}
    </span>
  );
}
