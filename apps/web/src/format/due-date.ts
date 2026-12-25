const SAO_PAULO_DATE = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Data de hoje em Brasília, `YYYY-MM-DD`. */
export function todayInSaoPaulo(now: Date): string {
  return SAO_PAULO_DATE.format(now);
}

function dayNumber(date: string): number {
  return Math.round(Date.parse(`${date}T00:00:00Z`) / 86_400_000);
}

/**
 * Dica ao lado do prazo: `(hoje)`, `(1 dia)` ou `(N dias)`. Data passada não tem dica (o aviso
 * do que falta, sob o campo, diz para escolher de hoje em diante).
 */
export function dueDateHint(dueDate: string, today: string): string | null {
  const days = dayNumber(dueDate) - dayNumber(today);
  if (days < 0) return null;
  if (days === 0) return '(hoje)';
  return days === 1 ? '(1 dia)' : `(${days} dias)`;
}

/** `date` (`YYYY-MM-DD`) mais `days` dias, no mesmo formato. */
export function addDays(date: string, days: number): string {
  return new Date((dayNumber(date) + days) * 86_400_000).toISOString().slice(0, 10);
}

/**
 * Ajuda do campo de prazo enquanto a data é a sugerida (some quando a pessoa a troca): um texto
 * só em Atribuir, lote, transição, Mudar prazo e Impedimentos.
 */
export function suggestedDueHelp(
  isSuggested: boolean,
  by: 'step' | 'route' = 'step',
): string | undefined {
  if (!isSuggested) return undefined;
  return by === 'route'
    ? 'Sugerido pelo fim do roteiro: a parada não passa do prazo dele.'
    : 'Sugerido pelo prazo da etapa, contado a partir de hoje.';
}
