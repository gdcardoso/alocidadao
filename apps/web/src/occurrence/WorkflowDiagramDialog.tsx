import type { OccurrenceWorkflow } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import { WorkflowDiagram } from '../workflow/WorkflowDiagram';
import type { DiagramStepNode, DiagramTransitionEdge } from '../workflow/layout';

export interface WorkflowDiagramDialogProps {
  workflow: OccurrenceWorkflow;
  onClose: () => void;
}

/** Modal somente leitura com o desenho completo do workflow e a etapa atual destacada. */
export function WorkflowDiagramDialog({ workflow, onClose }: WorkflowDiagramDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();

  const query = useQuery({
    queryKey: ['panel-workflow', tenantId, workflow.workflowId],
    queryFn: () => session.withAuth(() => api.panelWorkflow(tenantId, workflow.workflowId)),
  });

  const visitedStepIds = useMemo(() => {
    const ids = new Set<string>();
    for (const event of workflow.history) {
      if (event.fromStepId) ids.add(event.fromStepId);
      if (event.toStepId) ids.add(event.toStepId);
    }
    return [...ids];
  }, [workflow.history]);

  const diagramSteps: DiagramStepNode[] = useMemo(
    () =>
      (query.data?.steps ?? []).map((s) => ({
        id: s.id,
        key: s.key,
        name: s.name,
        stepType: s.stepType,
        stationLabel: s.useCategoryDepartment ? 'Posto da categoria' : s.departmentName,
        publicStatus: s.publicStatus,
        slaDays: s.slaDays,
        isInitial: s.isInitial,
        visibleToCitizen: s.visibleToCitizen,
        position: s.position,
      })),
    [query.data],
  );

  const diagramTransitions: DiagramTransitionEdge[] = useMemo(
    () =>
      (query.data?.transitions ?? []).map((t) => ({
        id: t.id,
        key: t.key,
        label: t.label,
        fromStepKey: t.fromStepKey,
        toStepKey: t.toStepKey,
        trigger: t.trigger,
        autoAfterDays: t.autoAfterDays,
      })),
    [query.data],
  );

  return (
    <Dialog
      title={`Workflow: ${workflow.workflowName}`}
      subtitle={`Versão v${workflow.versionNumber} · Etapa atual: ${workflow.currentStep.name}`}
      onClose={onClose}
      footer={
        <Button variant="secondary" size="sm" onClick={onClose}>
          Fechar
        </Button>
      }
    >
      {query.isError ? (
        <p role="alert">Não foi possível carregar o desenho do workflow.</p>
      ) : query.data ? (
        <WorkflowDiagram
          steps={diagramSteps}
          transitions={diagramTransitions}
          currentStepId={workflow.currentStep.id}
          visitedStepIds={visitedStepIds}
          height={400}
          ariaLabel={`Diagrama do workflow ${workflow.workflowName}`}
        />
      ) : (
        <p>Carregando diagrama…</p>
      )}
    </Dialog>
  );
}
