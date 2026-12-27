import type { WorkflowStepType } from '@alocidadao/shared';

/**
 * Onde a ocorrência está, na língua do gestor. O tipo da etapa ("Análise", "Campo") é
 * vocabulário do motor de fluxo e fica no backoffice; no painel, o filtro "Onde está" da Minha
 * fila, o selo da gaveta e a lista de etapas dizem isto.
 */
export const STEP_WHERE_LABELS: Record<WorkflowStepType, string> = {
  // "Na prefeitura" valia para tudo (a equipe em campo também é da prefeitura): o que a etapa de
  // análise quer dizer é que a vez é de quem confere na secretaria (A337).
  review: 'Com a secretaria',
  field: 'Em campo',
  citizen: 'Com o cidadão',
  final: 'Encerrada',
};
