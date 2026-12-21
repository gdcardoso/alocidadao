const MINUTE_MS = 60_000;

/** Espaço inseparável: "há 46 dias" não se parte no fim da linha em nenhuma tela. */
const NBSP = '\u00a0';

/**
 * Tempo desde `from` sem o "há": `N min`, `N h`, `1 dia` ou `N dias`. Menos de um minuto (ou
 * data futura) vale `1 min`, para a ação recém-feita não aparecer como "há 0 min".
 */
export function formatElapsedShort(from: Date, now: Date): string {
  const minutes = Math.max(1, Math.floor((now.getTime() - from.getTime()) / MINUTE_MS));
  if (minutes < 60) return `${minutes}${NBSP}min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}${NBSP}h`;
  const days = Math.floor(hours / 24);
  return days === 1 ? `1${NBSP}dia` : `${days}${NBSP}dias`;
}

/** Tempo desde `from`: `há N min`, `há N h`, `há 1 dia` ou `há N dias`. */
export function formatElapsed(from: Date, now: Date): string {
  return `há${NBSP}${formatElapsedShort(from, now)}`;
}
