import type { ReactNode } from 'react';
import styles from './CardMeta.module.css';

/**
 * Linha de apoio (cartão do celular, `DataTable cardMeta`, lista do mapa, registro de campo): os
 * itens separados por "·", cada um sem quebra no meio ("0 workflows ativos" nunca vira "0 /
 * workflows ativos"). O "·" é o começo do item seguinte: quando a linha quebra, ele desce junto,
 * em vez de ficar pendurado no fim da linha de cima. Itens vazios (`null`, `false`, '') saem.
 */
export function CardMeta({ items }: { items: readonly ReactNode[] }) {
  const visible = items.filter(
    (item) => item !== null && item !== undefined && item !== false && item !== '',
  );
  return (
    <span className={styles.meta}>
      {visible.map((item, index) => (
        // A ordem não muda entre renderizações: o índice basta como chave.
        <span key={index} className={index > 0 ? `${styles.item} ${styles.next}` : styles.item}>
          {item}
        </span>
      ))}
    </span>
  );
}
