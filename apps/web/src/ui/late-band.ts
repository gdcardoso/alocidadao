import { lateDaysText } from '@alocidadao/shared';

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
 * vencidas `late`. Com todas atrasadas, o vermelho continua apontando por onde começar. Numa
 * fila de até `WORST_COUNT` itens, ninguém vira `worst`: marcar todos não separa nada.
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
  const worst = new Set(
    rows.length > WORST_COUNT ? overdue.slice(0, WORST_COUNT).map((item) => item.id) : [],
  );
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
