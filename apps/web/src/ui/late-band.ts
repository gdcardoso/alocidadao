import { TRIAGE_LATE_HOURS } from '@alocidadao/shared';

/** Dias além do prazo a partir dos quais o atraso fica vermelho (antes disso, âmbar). */
export const VERY_LATE_DAYS = 7;

const DAY_MS = 86_400_000;

/** Faixa do prazo: `none` sem prazo vencido, `late` até 7 dias além, `very-late` depois. */
export type LateBand = 'none' | 'late' | 'very-late';

/** Faixa de um prazo (`dueAt`) em relação a agora. */
export function lateBand(dueAt: Date | null, now: Date): LateBand {
  if (!dueAt) return 'none';
  const over = now.getTime() - dueAt.getTime();
  if (over < 0) return 'none';
  return over > VERY_LATE_DAYS * DAY_MS ? 'very-late' : 'late';
}

/** Na triagem o prazo é `TRIAGE_LATE_HOURS` depois de entrar no status. */
export function triageLateBand(statusSince: Date, now: Date): LateBand {
  return lateBand(new Date(statusSince.getTime() + TRIAGE_LATE_HOURS * 3_600_000), now);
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
