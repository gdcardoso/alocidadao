import { daysLate, lateDaysText } from '@alocidadao/shared';

/**
 * "venceu há 50 dias" / "venceu hoje" para um prazo que já passou; `null` em dia. A mesma conta
 * de dias da etiqueta "Atrasada há N dias": quem lê a data não precisa compará-la com hoje.
 */
export function expiredText(dueAt: string | null, now: Date): string | null {
  if (!dueAt || new Date(dueAt).getTime() >= now.getTime()) return null;
  const days = lateDaysText(dueAt, now);
  return days === 'hoje' ? 'venceu hoje' : `venceu há\u00a0${days}`;
}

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
 * Faixas de uma fila: as que mais passaram do prazo ficam `worst` (marcador "Mais atrasada"), as
 * outras vencidas `late`. Entram grupos inteiros de mesmo atraso em dias de calendário (a conta da
 * etiqueta "Atrasada há N dias"), do maior para o menor, enquanto o total couber em `WORST_COUNT`;
 * um grupo que não cabe inteiro não entra, e se ninguém ficar de fora, ninguém leva. Com dados que
 * chegam em lote, empatar em dias é comum, e marcar dez de quinze não diz por onde começar. Depende só do atraso, não da posição: a mesma ocorrência leva ou não leva
 * o marcador em todas as listas onde o grupo do topo é o mesmo.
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
  // Grupos inteiros de mesmo atraso em dias, do maior para o menor, enquanto couberem.
  const marked: string[] = [];
  let i = 0;
  while (i < overdue.length) {
    const days = overdue[i]!.days;
    const group = overdue.filter((item) => item.days === days);
    if (marked.length + group.length > WORST_COUNT) break;
    marked.push(...group.map((item) => item.id));
    i += group.length;
  }
  const separates = marked.length < overdue.length;
  const worst = new Set(rows.length > WORST_COUNT && separates ? marked : []);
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
export function lateSummary(
  lateCount: number,
  oldestDueAt: string | null,
  now: Date,
  options: {
    /** Forma curta para dividir a linha com outro texto: `8 atrasadas, até 46 dias`. */
    compact?: boolean;
    /** Tamanho da fila: com menos atrasadas que o total, `3 de 13 atrasadas`. */
    total?: number;
  } = {},
): string {
  const { compact = false, total } = options;
  if (lateCount === 0) return '';
  const count =
    total !== undefined && total > lateCount
      ? `${lateCount} de ${total} ${lateCount === 1 ? 'atrasada' : 'atrasadas'}`
      : lateCount === 1
        ? '1 atrasada'
        : `${lateCount} atrasadas`;
  if (!oldestDueAt) return count;
  const oldest = lateDaysText(oldestDueAt, now);
  if (compact) {
    if (oldest === 'hoje') return `${count}, ${lateCount === 1 ? 'venceu' : 'venceram'} hoje`;
    return `${count}, ${lateCount === 1 ? 'há' : 'até'}\u00a0${oldest}`;
  }
  return oldest === 'hoje'
    ? `${count}, a mais atrasada venceu hoje`
    : `${count}, a mais atrasada há\u00a0${oldest}`;
}
