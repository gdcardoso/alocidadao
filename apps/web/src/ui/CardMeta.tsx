import { Fragment, type ReactNode } from 'react';
import styles from './CardMeta.module.css';

/**
 * Linha de apoio do cartão do celular (`DataTable cardMeta`): os itens separados por "·", cada um
 * sem quebra no meio ("0 workflows ativos" nunca vira "0 / workflows ativos"). Itens vazios
 * (`null`, `false`, '') saem.
 */
export function CardMeta({ items }: { items: readonly ReactNode[] }) {
  const visible = items.filter(
    (item) => item !== null && item !== undefined && item !== false && item !== '',
  );
  return (
    <span className={styles.meta}>
      {visible.map((item, index) => (
        <Fragment key={index}>
          {index > 0 ? (
            <span className={styles.sep} aria-hidden="true">
              ·
            </span>
          ) : null}
          <span className={styles.item}>{item}</span>
        </Fragment>
      ))}
    </span>
  );
}
