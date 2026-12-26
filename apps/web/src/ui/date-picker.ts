/**
 * Contas do seletor de data (A245): o texto digitado em `dd/mm/aaaa` e a grade do mês. Datas
 * sempre como `YYYY-MM-DD`, o formato que a API recebe; nada aqui depende do fuso.
 */

export const MONTH_NAMES = [
  'janeiro',
  'fevereiro',
  'março',
  'abril',
  'maio',
  'junho',
  'julho',
  'agosto',
  'setembro',
  'outubro',
  'novembro',
  'dezembro',
] as const;

export const WEEKDAY_NAMES = [
  'domingo',
  'segunda-feira',
  'terça-feira',
  'quarta-feira',
  'quinta-feira',
  'sexta-feira',
  'sábado',
] as const;

const DAY_MS = 86_400_000;

function utc(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`);
}

function toIso(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** `2026-11-01` → `01/11/2026`; vazio continua vazio. */
export function formatTyped(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
  const [year, month, day] = iso.split('-');
  return `${day}/${month}/${year}`;
}

/** Só os dígitos, com as barras no lugar: `01112026` → `01/11/2026`. */
export function maskTyped(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 8);
  if (digits.length <= 2) return digits;
  if (digits.length <= 4) return `${digits.slice(0, 2)}/${digits.slice(2)}`;
  return `${digits.slice(0, 2)}/${digits.slice(2, 4)}/${digits.slice(4)}`;
}

/** `dd/mm/aaaa` de um dia que existe → `YYYY-MM-DD`; incompleto ou inválido → null. */
export function parseTyped(text: string): string | null {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return null;
  const [, day, month, year] = match;
  if (Number(year) < 1900) return null;
  const iso = `${year}-${month}-${day}`;
  const date = utc(iso);
  return Number.isNaN(date.getTime()) || toIso(date) !== iso ? null : iso;
}

/** `iso` mais `days` dias. */
export function shiftDays(iso: string, days: number): string {
  return toIso(new Date(utc(iso).getTime() + days * DAY_MS));
}

/** `iso` mais `months` meses, no mesmo dia ou no último do mês (31 jan + 1 → 28 fev). */
export function shiftMonths(iso: string, months: number): string {
  const date = utc(iso);
  const target = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1));
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(date.getUTCDate(), lastDay));
  return toIso(target);
}

/** Dia da semana, 0 = domingo. */
export function weekday(iso: string): number {
  return utc(iso).getUTCDay();
}

/** Semanas do mês de `iso`, de domingo a sábado; `null` nos dias de fora do mês. */
export function monthWeeks(iso: string): (string | null)[][] {
  const date = utc(iso);
  const year = date.getUTCFullYear();
  const month = date.getUTCMonth();
  const first = toIso(new Date(Date.UTC(year, month, 1)));
  const days = new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
  const cells: (string | null)[] = Array.from({ length: weekday(first) }, () => null);
  for (let day = 0; day < days; day += 1) cells.push(shiftDays(first, day));
  while (cells.length % 7 !== 0) cells.push(null);
  const weeks: (string | null)[][] = [];
  for (let i = 0; i < cells.length; i += 7) weeks.push(cells.slice(i, i + 7));
  return weeks;
}

/** `janeiro de 2099`. */
export function monthTitle(iso: string): string {
  const date = utc(iso);
  return `${MONTH_NAMES[date.getUTCMonth()]} de ${date.getUTCFullYear()}`;
}

/** Nome do dia para o leitor de tela: `sexta-feira, 10 de janeiro de 2099`. */
export function dayLabel(iso: string): string {
  const date = utc(iso);
  return `${WEEKDAY_NAMES[date.getUTCDay()]}, ${date.getUTCDate()} de ${MONTH_NAMES[date.getUTCMonth()]} de ${date.getUTCFullYear()}`;
}

/** Dentro de `[min, max]` (cada ponta opcional). Comparar `YYYY-MM-DD` como texto basta. */
export function inRange(iso: string, min?: string, max?: string): boolean {
  return (!min || iso >= min) && (!max || iso <= max);
}

/** Leva `iso` para dentro de `[min, max]`. */
export function clampDate(iso: string, min?: string, max?: string): string {
  if (min && iso < min) return min;
  if (max && iso > max) return max;
  return iso;
}

/**
 * Completa o que dá para entender ao sair do campo (A290): `15/12` vira o ano de `today`, e
 * `15/12/26`, 2026. O resto volta como veio.
 */
export function completeTyped(text: string, today: string): string {
  const year = today.slice(0, 4);
  if (/^\d{2}\/\d{2}$/.test(text)) return `${text}/${year}`;
  if (/^\d{2}\/\d{2}\/\d{2}$/.test(text))
    return `${text.slice(0, 6)}${year.slice(0, 2)}${text.slice(6)}`;
  return text;
}

/** Por que o texto não é uma data, para dizer embaixo do campo (A290). */
export function invalidDateMessage(text: string): string {
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(text);
  if (!match) return 'Data incompleta: use dd/mm/aaaa.';
  const [, day, month, year] = match;
  const m = Number(month);
  if (m < 1 || m > 12) return `O mês ${month} não existe: use de 01 a 12.`;
  const last = new Date(Date.UTC(Number(year), m, 0)).getUTCDate();
  const name = MONTH_NAMES[m - 1]!;
  if (Number(day) < 1 || Number(day) > last) {
    return `${text} não existe: ${name} de ${year} vai até o dia ${last}.`;
  }
  return 'Use uma data a partir de 1900.';
}
