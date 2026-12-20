import { daysLate, lateDaysText } from '@alocidadao/shared';

/** Quantas atrasadas de uma fila levam o marcador "Mais atrasada": as que mais passaram do prazo. */
export const WORST_COUNT = 3;

/**
 * A partir de quantos dias além do prazo o atraso é grave (âmbar forte). Até aí o texto fica
 * neutro e só o relógio é âmbar: quando quase tudo está atrasado, o âmbar volta a separar.
 */
export const SEVERE_LATE_DAYS = 7;

/**
 * Faixa do prazo: `none` sem prazo vencido; `mild` vencido há até `SEVERE_LATE_DAYS` dias
 * (texto neutro, relógio âmbar); `late` vencido há mais (âmbar forte); `worst` entre as
 * `WORST_COUNT` que mais passaram do prazo na fila (âmbar forte e "Mais atrasada").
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
 * Faixas de uma fila: as que mais passaram do prazo ficam `worst`, as outras vencidas `late`.
 * O corte é em dias de calendário (a mesma conta da etiqueta "Atrasada há N dias"): quem empata
 * com a `WORST_COUNT`ª também leva o marcador, e ninguém o perde por milissegundos que a pessoa
 * não vê. Sem separar nada (fila de até `WORST_COUNT` itens, ou todas empatadas), ninguém leva.
 * O marcador é relativo à fila aberta, e o rótulo diz isso ("Mais atrasada", com a dica).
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
    .map((item) => ({ id: item.id, days: daysLate(item.due, now) }))
    .toSorted((a, b) => b.days - a.days);
  const cut = overdue[WORST_COUNT - 1]?.days;
  const marked =
    rows.length > WORST_COUNT && cut !== undefined
      ? overdue.filter((item) => item.days >= cut)
      : [];
  const worst = new Set(marked.length < overdue.length ? marked.map((item) => item.id) : []);
  return (row) => {
    if (worst.has(key(row))) return 'worst';
    const due = dueAt(row);
    return lateBand(due === null ? null : new Date(due), now);
  };
}

/**
 * Resumo do atraso de uma fila: `8 atrasadas, a mais atrasada há 46 dias`. Vazio sem atrasos.
 * Os dias vêm da mesma conta da etiqueta de cada linha (`lateDaysText`, calendário de
 * Brasília): o resumo nunca diz 41 quando a primeira linha diz 42.
 */
export function lateSummary(lateCount: number, oldestDueAt: string | null, now: Date): string {
  if (lateCount === 0) return '';
  const count = lateCount === 1 ? '1 atrasada' : `${lateCount} atrasadas`;
  if (!oldestDueAt) return count;
  const oldest = lateDaysText(oldestDueAt, now);
  return oldest === 'hoje'
    ? `${count}, a mais atrasada venceu hoje`
    : `${count}, a mais atrasada há ${oldest}`;
}
