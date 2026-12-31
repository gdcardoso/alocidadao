import { formatDateTime } from './date';

const MINUTE_MS = 60_000;
const NBSP = '\u00a0';

const DAY_KEY = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Dias de calendário em Brasília entre as duas datas. */
function calendarDays(from: Date, to: Date): number {
  const day = (date: Date) => Date.parse(`${DAY_KEY.format(date)}T00:00:00Z`);
  return Math.round((day(to) - day(from)) / 86_400_000);
}

/**
 * Tempo desde a abertura (#49): "agora há pouco" (menos de um minuto), "há N min", "há N h"
 * (menos de 24 h), "ontem" (o dia anterior no calendário de Brasília) ou "há N dias".
 */
export function formatOpenedAgo(opened: Date, now: Date): string {
  const minutes = Math.floor((now.getTime() - opened.getTime()) / MINUTE_MS);
  if (minutes < 1) return 'agora há pouco';
  if (minutes < 60) return `há${NBSP}${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `há${NBSP}${hours}${NBSP}h`;
  const days = Math.max(1, calendarDays(opened, now));
  return days === 1 ? 'ontem' : `há${NBSP}${days}${NBSP}dias`;
}

/** Data e hora da abertura com o tempo desde então: `21 out, 15:40 · há 2 h`. */
export function formatOpened(opened: Date, now: Date): string {
  return `${formatDateTime(opened)} · ${formatOpenedAgo(opened, now)}`;
}
