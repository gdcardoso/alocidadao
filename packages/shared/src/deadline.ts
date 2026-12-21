/** Situação do prazo da atividade ativa de uma ocorrência em atendimento. */
export const DEADLINE_STATUSES = ['none', 'on_time', 'due_soon', 'overdue'] as const;
export type DeadlineStatus = (typeof DEADLINE_STATUSES)[number];

/** Até quantos dias (de calendário, em Brasília) antes do vencimento o prazo está "a vencer". */
export const DUE_SOON_DAYS = 2;

/** Situações que o mapa aceita como filtro (`none` não é filtro). */
export const DEADLINE_FILTERS = ['on_time', 'due_soon', 'overdue'] as const;
export type DeadlineFilter = (typeof DEADLINE_FILTERS)[number];

const DAY_MS = 86_400_000;

const saoPauloDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo' });

/** Número de dias do calendário de Brasília (AAAA-MM-DD tratado como UTC à meia-noite). */
function calendarDay(date: Date): number {
  return Date.parse(`${saoPauloDay.format(date)}T00:00:00Z`) / DAY_MS;
}

const plural = (n: number) => (n === 1 ? 'dia' : 'dias');

/**
 * Espaço inseparável: "há 45 dias" não se parte no fim da linha, em nenhuma tela, porque o
 * texto já sai assim daqui (antes cada tela remendava).
 */
const NBSP = '\u00a0';

/**
 * Dias de atraso no calendário de Brasília (0 = venceu hoje), a mesma conta da etiqueta: um
 * resumo que diga "há N dias" usa esta, para bater com as linhas da fila.
 */
export function daysLate(dueAt: string, now: Date): number {
  return Math.max(0, calendarDay(now) - calendarDay(new Date(dueAt)));
}

/** "hoje", "1 dia" ou "N dias" de atraso, pela mesma conta de `deadlineTag`. */
export function lateDaysText(dueAt: string, now: Date): string {
  const late = daysLate(dueAt, now);
  return late === 0 ? 'hoje' : `${late}${NBSP}${plural(late)}`;
}

/** Texto da etiqueta do ponto: dias contados no calendário de Brasília. */
export function deadlineTag(dueAt: string, now: Date): string {
  const due = new Date(dueAt);
  const days = calendarDay(due) - calendarDay(now);
  if (due.getTime() < now.getTime()) {
    if (days === 0) return 'Atrasada hoje';
    const late = -days;
    return `Atrasada há${NBSP}${late}${NBSP}${plural(late)}`;
  }
  if (days === 0) return 'Vence hoje';
  if (days === 1) return 'Vence amanhã';
  return `Vence em${NBSP}${days}${NBSP}dias`;
}
