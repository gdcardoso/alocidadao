import { WORKFLOW_NAME_MAX, type WorkflowSummary } from '@alocidadao/shared';

/** Nome sugerido para a cópia de um workflow, cortado no limite sem partir um emoji ao meio. */
export function cloneWorkflowName(name: string): string {
  let result = '';
  for (const char of `Cópia de ${name}`) {
    if (result.length + char.length > WORKFLOW_NAME_MAX) break;
    result += char;
  }
  return result;
}

/** Qual versão vai para a cópia, na mesma regra da API: o rascunho, senão a publicada. */
export function cloneSourceText(workflow: WorkflowSummary): string {
  const draft = workflow.versions.find((v) => v.status === 'draft');
  if (draft) return `Copia o rascunho atual (v${draft.versionNumber}), não a versão publicada.`;
  return `Copia a versão publicada (v${workflow.publishedVersionNumber ?? 1}).`;
}
