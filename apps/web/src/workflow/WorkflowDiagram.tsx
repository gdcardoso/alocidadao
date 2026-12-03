import '@xyflow/react/dist/style.css';
import { WORKFLOW_STEP_TYPE_LABELS } from '@alocidadao/shared';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import { useMemo } from 'react';
import { computeWorkflowLayout, type DiagramStepNode, type DiagramTransitionEdge } from './layout';
import styles from './WorkflowDiagram.module.css';

interface StepNodeData extends Record<string, unknown> {
  step: DiagramStepNode;
  isCurrent: boolean;
  isVisited: boolean;
  isSelected: boolean;
  selectable: boolean;
}

type StepFlowNode = Node<StepNodeData, 'workflowStep'>;

const TYPE_CLASS: Record<DiagramStepNode['stepType'], string> = {
  review: styles.typeReview!,
  field: styles.typeField!,
  citizen: styles.typeCitizen!,
  final: styles.typeFinal!,
};

function WorkflowStepNode({ data }: NodeProps<StepFlowNode>) {
  const { step, isCurrent, isVisited, isSelected, selectable } = data;
  const classes = [
    styles.node,
    selectable && styles.nodeSelectable,
    isSelected && styles.nodeSelected,
    isCurrent && styles.nodeCurrent,
    !isCurrent && isVisited && styles.nodeVisited,
    step.stepType === 'final' && styles.nodeFinal,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} data-step-key={step.key}>
      <Handle type="target" position={Position.Left} className={styles.handle} />
      <div className={styles.topRow}>
        <span className={`${styles.typePill} ${TYPE_CLASS[step.stepType]}`}>
          {WORKFLOW_STEP_TYPE_LABELS[step.stepType]}
        </span>
        {step.isInitial ? <span className={styles.initialTag}>Início</span> : null}
      </div>
      <div className={styles.name}>{step.name}</div>
      <div className={styles.meta}>
        {step.stationLabel ? <span className={styles.station}>{step.stationLabel}</span> : null}
        {step.slaDays !== null ? (
          <span>
            SLA {step.slaDays} {step.slaDays === 1 ? 'dia' : 'dias'}
          </span>
        ) : null}
        {step.visibleToCitizen ? <span>Visível ao cidadão</span> : null}
      </div>
      <Handle type="source" position={Position.Right} className={styles.handle} />
    </div>
  );
}

const NODE_TYPES = {
  workflowStep: WorkflowStepNode,
};

export interface WorkflowDiagramProps {
  steps: readonly DiagramStepNode[];
  transitions: readonly DiagramTransitionEdge[];
  currentStepId?: string | null;
  visitedStepIds?: readonly string[];
  selectedStepKey?: string | null;
  onSelectStep?: (stepKey: string) => void;
  height?: number;
  ariaLabel?: string;
}

/**
 * Visualização somente leitura do grafo de postos em React Flow, estilizada no design system
 * do Alô Cidadão. Usada tanto no editor do Backoffice quanto no modal de acompanhamento do Painel.
 */
export function WorkflowDiagram({
  steps,
  transitions,
  currentStepId,
  visitedStepIds = [],
  selectedStepKey,
  onSelectStep,
  height = 380,
  ariaLabel = 'Diagrama do workflow',
}: WorkflowDiagramProps) {
  const visitedSet = useMemo(() => new Set(visitedStepIds), [visitedStepIds]);

  const { nodes, edges } = useMemo(() => {
    const positions = computeWorkflowLayout(steps, transitions);
    const flowNodes: StepFlowNode[] = steps.map((step) => ({
      id: step.key,
      type: 'workflowStep',
      position: positions.get(step.key) ?? { x: 0, y: 0 },
      draggable: false,
      selectable: Boolean(onSelectStep),
      data: {
        step,
        isCurrent: Boolean(
          currentStepId && (step.id === currentStepId || step.key === currentStepId),
        ),
        isVisited: visitedSet.has(step.id) || visitedSet.has(step.key),
        isSelected: selectedStepKey === step.key,
        selectable: Boolean(onSelectStep),
      },
    }));

    const flowEdges: Edge[] = transitions.map((t, index) => {
      const isAuto = t.trigger !== 'manual';
      const label =
        t.trigger === 'auto_timeout' && t.autoAfterDays
          ? `${t.label} (${t.autoAfterDays}d)`
          : t.label;
      return {
        id: `${t.fromStepKey}-${t.key}-${t.toStepKey}-${index}`,
        source: t.fromStepKey,
        target: t.toStepKey,
        label,
        animated: t.trigger === 'auto_timeout',
        markerEnd: { type: MarkerType.ArrowClosed, color: isAuto ? '#475569' : '#0057b8' },
        style: {
          stroke: isAuto ? '#64748b' : '#0057b8',
          strokeWidth: 1.75,
          strokeDasharray: isAuto ? '5 4' : undefined,
        },
        labelStyle: {
          fill: '#0f172a',
          fontSize: 11,
          fontWeight: 600,
          fontFamily: 'Source Sans 3, system-ui, sans-serif',
        },
        labelBgStyle: {
          fill: '#ffffff',
          fillOpacity: 0.92,
        },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 4,
      };
    });

    return { nodes: flowNodes, edges: flowEdges };
  }, [steps, transitions, currentStepId, visitedSet, selectedStepKey, onSelectStep]);

  const showProgressLegend = Boolean(currentStepId || visitedStepIds.length > 0);

  return (
    <div className={styles.container} role="region" aria-label={ariaLabel}>
      <div style={{ width: '100%', height }}>
        <ReactFlow
          nodes={nodes}
          edges={edges}
          nodeTypes={NODE_TYPES}
          fitView
          fitViewOptions={{ padding: 0.2 }}
          nodesDraggable={false}
          nodesConnectable={false}
          elementsSelectable={Boolean(onSelectStep)}
          panOnScroll
          proOptions={{ hideAttribution: true }}
          onNodeClick={onSelectStep ? (_event, node) => onSelectStep(node.id) : undefined}
        >
          <Background color="#cbd5e1" gap={18} size={1} />
          <Controls showInteractive={false} />
        </ReactFlow>
      </div>
      {showProgressLegend ? (
        <div className={styles.legend}>
          <span className={styles.legendItem}>
            <span className={`${styles.dot} ${styles.dotCurrent}`} aria-hidden="true" />
            Etapa atual
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.dot} ${styles.dotVisited}`} aria-hidden="true" />
            Já percorrida
          </span>
          <span className={styles.legendItem}>
            <span className={`${styles.dot} ${styles.dotPending}`} aria-hidden="true" />
            Demais etapas
          </span>
        </div>
      ) : null}
    </div>
  );
}
