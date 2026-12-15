/** Quantas atrasadas de uma fila ficam em vermelho: as que mais passaram do prazo. */
export const WORST_COUNT = 3;

/**
 * Faixa do prazo: `none` sem prazo vencido; `late` vencido (âmbar); `worst` entre as
 * `WORST_COUNT` que mais passaram do prazo na fila (vermelho, "faça agora").
 */
export type LateBand = 'none' | 'late' | 'worst';

/** Faixa de um prazo sozinho, sem a fila em volta: vencido é `late`. */
export function lateBand(dueAt: Date | null, now: Date): LateBand {
  if (!dueAt) return 'none';
  return dueAt.getTime() < now.getTime() ? 'late' : 'none';
}

/**
 * Faixas de uma fila: as `WORST_COUNT` que mais passaram do prazo ficam `worst`, as outras
 * vencidas `late`. Com todas atrasadas, o vermelho continua apontando por onde começar.
 */
export function queueBands<T>(
  rows: readonly T[],
  key: (row: T) => string,
  dueAt: (row: T) => string | null,
  now: Date,
): (row: T) => LateBand {
  const overdue = rows
    .map((row) => ({ id: key(row), due: dueAt(row) }))
    .filter((item): item is { id: string; due: string } => {
      return item.due !== null && Date.parse(item.due) < now.getTime();
    })
    .toSorted((a, b) => Date.parse(a.due) - Date.parse(b.due));
  const worst = new Set(overdue.slice(0, WORST_COUNT).map((item) => item.id));
  const late = new Set(overdue.map((item) => item.id));
  return (row) => (worst.has(key(row)) ? 'worst' : late.has(key(row)) ? 'late' : 'none');
}

/**
 * Resumo do atraso de uma fila: `8 atrasadas, a mais antiga há 46 dias`. Vazio sem atrasos.
 * `oldest` já vem formatado (ex.: `46 dias`).
 */
export function lateSummary(
  lateCount: number,
  oldest: string | null,
  lead = 'a mais antiga há',
): string {
  if (lateCount === 0) return '';
  const count = lateCount === 1 ? '1 atrasada' : `${lateCount} atrasadas`;
  return oldest ? `${count}, ${lead} ${oldest}` : count;
}
