import { schema, type Transaction } from '@alocidadao/db';
import type { PanelTransitionKey } from '@alocidadao/shared';
import { and, eq, isNull } from 'drizzle-orm';

const {
  categories,
  departments,
  occurrenceWorkflows,
  occurrences,
  workflowSteps,
  workflowTransitions,
} = schema;

export interface PanelTransitionTarget {
  departmentId: string;
  departmentName: string;
}

/**
 * Secretaria da etapa para onde a transição `key` do painel leva a ocorrência, a partir da etapa
 * atual do fluxo dela. É a secretaria das equipes que podem receber a atividade ao atribuir
 * pela Triagem: num fluxo com a Triagem numa secretaria e a Execução em outra (como o modelo
 * "Buraco na via"), a equipe é a da Execução, não a da Triagem (#11, BUG-01).
 *
 * `null` quando a ocorrência não tem fluxo aberto, a etapa atual não tem essa transição ou o
 * destino não tem secretaria: quem chama cai na regra de antes.
 */
export async function panelTransitionTarget(
  tx: Transaction,
  tenantId: string,
  occurrenceId: string,
  key: PanelTransitionKey,
): Promise<PanelTransitionTarget | null> {
  const [row] = await tx
    .select({
      useCategoryDepartment: workflowSteps.useCategoryDepartment,
      stepDepartmentId: workflowSteps.departmentId,
      categoryDepartmentId: categories.departmentId,
    })
    .from(occurrenceWorkflows)
    .innerJoin(
      workflowTransitions,
      and(
        eq(workflowTransitions.tenantId, occurrenceWorkflows.tenantId),
        eq(workflowTransitions.versionId, occurrenceWorkflows.versionId),
        eq(workflowTransitions.fromStepId, occurrenceWorkflows.currentStepId),
        eq(workflowTransitions.key, key),
      ),
    )
    .innerJoin(workflowSteps, eq(workflowSteps.id, workflowTransitions.toStepId))
    .innerJoin(occurrences, eq(occurrences.id, occurrenceWorkflows.occurrenceId))
    .innerJoin(categories, eq(categories.id, occurrences.categoryId))
    .where(
      and(
        eq(occurrenceWorkflows.tenantId, tenantId),
        eq(occurrenceWorkflows.occurrenceId, occurrenceId),
        isNull(occurrenceWorkflows.closedAt),
      ),
    )
    .limit(1);
  if (!row) return null;
  const departmentId = row.useCategoryDepartment ? row.categoryDepartmentId : row.stepDepartmentId;
  if (!departmentId) return null;
  const [dept] = await tx
    .select({ name: departments.name })
    .from(departments)
    .where(and(eq(departments.tenantId, tenantId), eq(departments.id, departmentId)))
    .limit(1);
  return dept ? { departmentId, departmentName: dept.name } : null;
}
