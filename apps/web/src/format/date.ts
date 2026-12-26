const MONTHS = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

const PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  day: 'numeric',
  month: 'numeric',
});

const YEAR_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
});

const yearOf = (date: Date) =>
  YEAR_PARTS.formatToParts(date).find((part) => part.type === 'year')?.value ?? '';

/**
 * Dia e mês abreviado no horário de Brasília: `20 out`. De outro ano, com o ano (`20 out 2025`):
 * "2 nov" sem ano ficava ambíguo na virada (A305).
 */
export function formatDayMonth(date: Date, now: Date = new Date()): string {
  const parts = PARTS.formatToParts(date);
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  const month = Number(parts.find((part) => part.type === 'month')?.value ?? '1');
  const base = `${day} ${MONTHS[month - 1]}`;
  return yearOf(date) === yearOf(now) ? base : `${base} ${yearOf(date)}`;
}

/** Dia e mês abreviado, sempre sem o ano: base de `formatDate`, que põe o ano sempre. */
function dayMonthOnly(date: Date): string {
  const parts = PARTS.formatToParts(date);
  const day = parts.find((part) => part.type === 'day')?.value ?? '';
  const month = Number(parts.find((part) => part.type === 'month')?.value ?? '1');
  return `${day} ${MONTHS[month - 1]}`;
}

const DATE_TIME_PARTS = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/Sao_Paulo',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

/** Dia, mês abreviado e hora no horário de Brasília: `21 out, 15:40` (de outro ano, com o ano). */
export function formatDateTime(date: Date): string {
  const parts = DATE_TIME_PARTS.formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${formatDayMonth(date)}, ${hour}:${minute}`;
}

/** Dia, mês abreviado e ano no horário de Brasília: `20 out 2026`. */
export function formatDate(date: Date): string {
  return `${dayMonthOnly(date)} ${yearOf(date)}`;
}

/**
 * Dia, mês abreviado, ano e hora no horário de Brasília: `21 out 2026, 15:40`. O backoffice usava
 * `21/10/2026` e o painel `21 out 2026` para a mesma data (A265): um formato só.
 */
export function formatFullDateTime(date: Date): string {
  const parts = DATE_TIME_PARTS.formatToParts(date);
  const hour = parts.find((part) => part.type === 'hour')?.value ?? '00';
  const minute = parts.find((part) => part.type === 'minute')?.value ?? '00';
  return `${formatDate(date)}, ${hour}:${minute}`;
}
