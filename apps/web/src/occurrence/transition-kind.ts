import type { AvailableWorkflowTransition } from '@alocidadao/shared';

/**
 * Transição que recusa a ocorrência: a etapa de destino mostra "Recusada" ao cidadão. Ela usa
 * o mesmo diálogo do Recusar da triagem (motivo para os cidadãos, efeito, botão de perigo).
 * Sem o status de destino (resposta antiga), vale a convenção da chave em etapa final.
 */
export function isRefusal(transition: AvailableWorkflowTransition): boolean {
  if (transition.toPublicStatus) return transition.toPublicStatus === 'rejected';
  return transition.toStepType === 'final' && transition.key.includes('recus');
}
