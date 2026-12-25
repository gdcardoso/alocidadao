import type { ReactNode } from 'react';
import styles from './CardMeta.module.css';

/**
 * Linha de apoio (cartão do celular, `DataTable cardMeta`, lista do mapa, registro de campo): os
 * itens separados por "·", cada um sem quebra no meio ("0 workflows ativos" nunca vira "0 /
 * workflows ativos"). O "·" nunca fica pendurado, nem no fim nem no começo de uma linha: o do
 * item que abre a linha fica recortado (ver o CSS). Itens vazios (`null`, `false`, '') saem.
 */
export function CardMeta({
  items,
  wrap = false,
}: {
  items: readonly ReactNode[];
  /** Frases (subtítulos): o item longo quebra em linhas em vez de cortar com reticências. */
  wrap?: boolean;
}) {
  const visible = items.filter(
    (item) => item !== null && item !== undefined && item !== false && item !== '',
  );
  return (
    <span className={wrap ? `${styles.meta} ${styles.wrap}` : styles.meta}>
      <span className={styles.row}>
        {visible.map((item, index) => (
          // A ordem não muda entre renderizações: o índice basta como chave.
          <span key={index} className={styles.item}>
            {/* O "·" visível é do CSS; este é o que o leitor de tela ouve (e o texto corrido). */}
            {index > 0 ? <span className={styles.srOnly}> · </span> : null}
            {item}
          </span>
        ))}
      </span>
    </span>
  );
}
