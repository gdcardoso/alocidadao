import type { WorkflowStepType } from '@alocidadao/shared';

/**
 * Onde a ocorrência está, na língua do gestor. O tipo da etapa ("Análise", "Campo") é
 * vocabulário do motor de fluxo e fica no backoffice; no painel, o filtro "Onde está" da Minha
 * fila, o selo da gaveta e a lista de etapas dizem isto.
 */
export const STEP_WHERE_LABELS: Record<WorkflowStepType, string> = {
  review: 'Na prefeitura',
  field: 'Em campo',
  citizen: 'Com o cidadão',
  final: 'Encerrada',
};
