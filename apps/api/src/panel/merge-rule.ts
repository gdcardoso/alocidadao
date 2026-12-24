/**
 * Quem fica numa junção de duas ocorrências: a que tem atividade de equipe; sem atividade em
 * nenhuma, a pendente da concessionária (#14), para os relatos esperarem junto em vez de tirar a
 * ocorrência da pendência; senão, a aberta no painel. A junção e o botão da sugestão usam a mesma
 * regra, para o botão dizer para onde os relatos vão.
 */
export function otherOccurrenceStays(input: {
  openedHasWorkOrder: boolean;
  otherHasWorkOrder: boolean;
  openedStatus: string;
  otherStatus: string;
}): boolean {
  if (input.otherHasWorkOrder) return true;
  if (input.openedHasWorkOrder) return false;
  return input.otherStatus === 'pending_utility' && input.openedStatus !== 'pending_utility';
}
