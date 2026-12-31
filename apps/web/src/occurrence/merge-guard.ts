import type { AvailableWorkflowTransition, OccurrenceDetail } from '@alocidadao/shared';

/**
 * Bloqueio por relato parecido sem decisão (#50), a mesma condição do servidor: a ocorrência
 * ainda não foi à execução (sem atividade ativa, fora da concessionária) e tem sugestão no bloco
 * "relato parecido". `suggestionCount` é o número de blocos à vista.
 */
export function blockedBySuggestion(detail: OccurrenceDetail, suggestionCount: number): boolean {
  return suggestionCount > 0 && !detail.activeWorkOrder && detail.status !== 'pending_utility';
}

/** A transição leva à execução: etapa de campo ou concessionária (#50). */
export function leadsToExecution(transition: AvailableWorkflowTransition): boolean {
  return transition.toStepType === 'field' || transition.toPublicStatus === 'pending_utility';
}

/** Texto da dica abaixo do botão bloqueado. */
export function suggestionHint(count: number, merging: boolean): string {
  if (merging) return 'Juntando em instantes';
  return count === 1
    ? 'Decida sobre o relato parecido para atribuir'
    : 'Decida sobre os relatos parecidos para atribuir';
}
