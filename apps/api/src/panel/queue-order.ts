import type { QueueSortChoice } from '@alocidadao/shared';
import { sql, type SQL } from 'drizzle-orm';

/** Colunas (ou expressões) que a ordem de uma aba de "Minha fila" usa. */
export interface QueueOrderColumns {
  /** Abertura: o relato não cancelado mais antigo. */
  opened: SQL;
  protocol: SQL;
  /** Desempate final, estável. */
  id: SQL;
  due?: SQL;
  stage?: SQL;
}

/**
 * `ORDER BY` de uma aba de "Minha fila" (#49):
 * - abertura: pela data, depois pelo protocolo, na mesma direção;
 * - prazo: sem prazo no fim nas duas direções; no empate, a abertura mais recente;
 * - etapa: pelo nome sem diferença de maiúsculas; no empate, o prazo mais próximo.
 */
export function queueOrderSql(choice: QueueSortChoice, columns: QueueOrderColumns): SQL {
  const direction = sql.raw(choice.order === 'asc' ? 'ASC' : 'DESC');
  const byOpened = sql`${columns.opened} ${direction} NULLS LAST, ${columns.protocol} ${direction} NULLS LAST`;
  if (choice.sort === 'due' && columns.due) {
    return sql`${columns.due} ${direction} NULLS LAST, ${columns.opened} DESC NULLS LAST, ${columns.id}`;
  }
  if (choice.sort === 'stage' && columns.stage) {
    const tie = columns.due ? sql`, ${columns.due} ASC NULLS LAST` : sql``;
    return sql`lower(${columns.stage}) ${direction}${tie}, ${columns.id}`;
  }
  return sql`${byOpened}, ${columns.id}`;
}
