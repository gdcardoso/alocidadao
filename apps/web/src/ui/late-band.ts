/** Quantas atrasadas de uma fila levam o marcador "Prioridade": as que mais passaram do prazo. */
export const WORST_COUNT = 3;

/**
 * A partir de quantos dias além do prazo o atraso é grave (âmbar forte). Até aí o texto fica
 * neutro e só o relógio é âmbar: quando quase tudo está atrasado, o âmbar volta a separar.
 */
export const SEVERE_LATE_DAYS = 7;

/**
 * Faixa do prazo: `none` sem prazo vencido; `mild` vencido há até `SEVERE_LATE_DAYS` dias
 * (texto neutro, relógio âmbar); `late` vencido há mais (âmbar forte); `worst` entre as
 * `WORST_COUNT` que mais passaram do prazo na fila (âmbar forte e "Prioridade").
 */
export type LateBand = 'none' | 'mild' | 'late' | 'worst';

/** Faixa de um prazo sozinho, sem a fila em volta. */
export function lateBand(dueAt: Date | null, now: Date): LateBand {
  if (!dueAt) return 'none';
  const overdueMs = now.getTime() - dueAt.getTime();
  if (overdueMs <= 0) return 'none';
  return overdueMs > SEVERE_LATE_DAYS * 86_400_000 ? 'late' : 'mild';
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
  return (row) => {
    if (worst.has(key(row))) return 'worst';
    const due = dueAt(row);
    return lateBand(due === null ? null : new Date(due), now);
  };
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
