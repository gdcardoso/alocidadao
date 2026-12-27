import { DEADLINE_PIN_COLORS, PIN_COLORS } from './map-style';
import styles from './MapPage.module.css';

const ITEMS = [
  { color: DEADLINE_PIN_COLORS.on_time, label: 'No prazo' },
  { color: DEADLINE_PIN_COLORS.due_soon, label: 'Vence em até 2 dias' },
  { color: DEADLINE_PIN_COLORS.overdue, label: 'Atrasada' },
  { color: DEADLINE_PIN_COLORS.none, label: 'Sem prazo' },
] as const;

/**
 * Aberta só na tela larga; abaixo de 1280 (tablet, notebook pequeno, celular) começa fechada:
 * aberta, cobria pinos do canto (A326).
 */
const openByDefault = () =>
  typeof window === 'undefined' || !window.matchMedia
    ? true
    : window.matchMedia('(min-width: 1280px)').matches;

/** Legenda do mapa (canto inferior esquerdo): a cor do pino é a situação do prazo. */
export function MapLegend() {
  return (
    <details className={styles.legend} open={openByDefault()}>
      <summary className={styles.legendTitle}>Situação do prazo</summary>
      <ul className={styles.legendList}>
        {ITEMS.map((item) => (
          <li key={item.label}>
            <span className={styles.legendDot} style={{ background: item.color }} />
            {item.label}
          </li>
        ))}
      </ul>
      <p className={styles.legendNote}>Pino maior: mais relatos na ocorrência</p>
      <p className={styles.legendNote}>Com anel e número: grupo de ocorrências</p>
      <p className={styles.legendNote}>
        <span
          className={styles.legendRiskMark}
          style={{ background: PIN_COLORS.danger }}
          aria-hidden="true"
        >
          !
        </span>
        Marca vermelha no canto: algum relato indicou risco
      </p>
    </details>
  );
}
