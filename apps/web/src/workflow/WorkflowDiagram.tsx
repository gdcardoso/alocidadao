import '@xyflow/react/dist/style.css';
import { WORKFLOW_STEP_TYPE_LABELS } from '@alocidadao/shared';
import {
  Background,
  BaseEdge,
  Controls,
  Handle,
  MarkerType,
  type NodeChangeset,
  Position,
  ReactFlow,
  getBezierPath,
  type Edge,
  type EdgeProps,
  type Node,
  type NodeProps,
  ViewportPortal,
  type AriaLabelConfig,
} from '@xyflow/react';
import { CircleAlert, Plus } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { plural, stepPhrase, stepTitle } from './builder/labels';
import type { BuilderTarget } from './builder/problems';
import { placeEdgeLabels, type Box, type LabelPlacement } from './edge-labels';
import { KeepInView } from './keep-in-view';
import { computeWorkflowLayout, type DiagramStepNode, type DiagramTransitionEdge } from './layout';
import styles from './WorkflowDiagram.module.css';

interface StepNodeData extends Record<string, unknown> {
  step: DiagramStepNode;
  isCurrent: boolean;
  isVisited: boolean;
  isSelected: boolean;
  selectable: boolean;
  hasProblem: boolean;
  /** Modo de edição: a caixa é um botão que abre a etapa. */
  onOpen?: (uid: string) => void;
}

type StepFlowNode = Node<StepNodeData, 'workflowStep'>;

interface TransitionEdgeData extends Record<string, unknown> {
  uid: string;
  label: string;
  /** Nome acessível do rótulo ("Transição Aprovar, de Vistoria para Confirmação"). */
  accessibleName: string;
  /** Lugar do rótulo, calculado com todos os rótulos e caixas para um não cobrir o outro. */
  placement?: LabelPlacement;
  isSelected: boolean;
  hasProblem: boolean;
  /** Há uma etapa aberta e esta seta não sai dela nem chega nela: fica apagada (A325). */
  dimmed?: boolean;
  onOpen?: (uid: string) => void;
}

type TransitionFlowEdge = Edge<TransitionEdgeData, 'workflowTransition'>;

const TYPE_CLASS: Record<DiagramStepNode['stepType'], string> = {
  review: styles.typeReview!,
  field: styles.typeField!,
  citizen: styles.typeCitizen!,
  final: styles.typeFinal!,
};

/**
 * Nome acessível da caixa, com o que ela mostra ("Etapa Vistoria, tipo Campo, secretaria Obras,
 * prazo 2 dias, Início, Corrigir"): o comando de voz acha o botão pelo texto visível.
 */
function stepAccessibleName(step: DiagramStepNode, hasProblem: boolean): string {
  return [
    stepPhrase(step.name),
    `tipo ${WORKFLOW_STEP_TYPE_LABELS[step.stepType]}`,
    step.stationLabel ? `secretaria ${step.stationLabel}` : null,
    step.slaDays !== null ? `prazo ${step.slaDays} ${step.slaDays === 1 ? 'dia' : 'dias'}` : null,
    step.visibleToCitizen ? 'visível ao cidadão' : null,
    step.isInitial ? 'Início' : null,
    hasProblem ? 'Corrigir' : null,
  ]
    .filter(Boolean)
    .join(', ');
}

/** Conteúdo da caixa, só com `span`: no modo de edição ele fica dentro de um `button`. */
function StepBody({ step, hasProblem }: { step: DiagramStepNode; hasProblem: boolean }) {
  return (
    <>
      <span className={styles.topRow}>
        <span className={`${styles.typePill} ${TYPE_CLASS[step.stepType]}`}>
          {WORKFLOW_STEP_TYPE_LABELS[step.stepType]}
        </span>
        {step.isInitial ? <span className={styles.initialTag}>Início</span> : null}
      </span>
      <span className={styles.name}>{stepTitle(step.name)}</span>
      <span className={styles.meta}>
        {step.stationLabel ? <span className={styles.station}>{step.stationLabel}</span> : null}
        {step.slaDays !== null ? (
          <span>
            Prazo {step.slaDays} {step.slaDays === 1 ? 'dia' : 'dias'}
          </span>
        ) : null}
        {step.visibleToCitizen ? <span>Visível ao cidadão</span> : null}
      </span>
      {hasProblem ? (
        <span className={styles.problem}>
          <CircleAlert size={13} aria-hidden="true" />
          Corrigir
        </span>
      ) : null}
    </>
  );
}

function WorkflowStepNode({ data }: NodeProps<StepFlowNode>) {
  const { step, isCurrent, isVisited, isSelected, selectable, hasProblem, onOpen } = data;
  const classes = [
    styles.node,
    selectable && styles.nodeSelectable,
    isSelected && styles.nodeSelected,
    isCurrent && styles.nodeCurrent,
    !isCurrent && isVisited && styles.nodeVisited,
    step.stepType === 'final' && styles.nodeFinal,
    hasProblem && styles.nodeProblem,
    onOpen && styles.nodeEditable,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div className={classes} data-step-key={step.key}>
      <Handle type="target" position={Position.Left} className={styles.handle} />
      {onOpen ? (
        <button
          type="button"
          className={`${styles.nodeButton} nodrag nopan`}
          aria-label={stepAccessibleName(step, hasProblem)}
          aria-current={isSelected ? 'true' : undefined}
          data-uid={step.uid}
          onClick={() => onOpen(step.uid)}
        >
          <StepBody step={step} hasProblem={hasProblem} />
        </button>
      ) : (
        <StepBody step={step} hasProblem={hasProblem} />
      )}
      <Handle type="source" position={Position.Right} className={styles.handle} />
    </div>
  );
}

/** Seta com o rótulo em botão (modo de edição): o rótulo é o alvo de clique e de teclado. */
function WorkflowTransitionEdge({
  sourceX,
  sourceY,
  targetX,
  targetY,
  sourcePosition,
  targetPosition,
  markerEnd,
  style,
  data,
}: EdgeProps<TransitionFlowEdge>) {
  const [curve, middleX, middleY] = getBezierPath({
    sourceX,
    sourceY,
    targetX,
    targetY,
    sourcePosition,
    targetPosition,
  });
  if (!data) return null;
  const labelX = data.placement?.x ?? middleX;
  const labelY = data.placement?.y ?? middleY;
  // Rótulo deslocado: a seta passa por ele, para ficar claro de quem é o rótulo. Indo para a
  // direita, entra pela esquerda do rótulo; na seta de volta, entra pela direita e sai pela esquerda.
  const forward = sourceX < labelX && labelX < targetX;
  const backward = labelX < sourceX && targetX < labelX;
  const path =
    data.placement?.moved && (forward || backward)
      ? `${
          getBezierPath({
            sourceX,
            sourceY,
            sourcePosition,
            targetX: labelX,
            targetY: labelY,
            targetPosition: forward ? Position.Left : Position.Right,
          })[0]
        } ${
          getBezierPath({
            sourceX: labelX,
            sourceY: labelY,
            sourcePosition: forward ? Position.Right : Position.Left,
            targetX,
            targetY,
            targetPosition,
          })[0]
        }`
      : curve;
  const classes = [
    styles.edgeLabel,
    data.isSelected && styles.edgeLabelSelected,
    data.hasProblem && styles.edgeLabelProblem,
    data.dimmed && styles.edgeLabelDim,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <>
      <BaseEdge path={path} markerEnd={markerEnd} style={style} />
      {/* Camada depois das caixas (a do rótulo de seta vem antes): no Tab, as etapas vêm primeiro. */}
      <ViewportPortal>
        <button
          type="button"
          className={`${classes} nodrag nopan`}
          style={{ transform: `translate(-50%, -50%) translate(${labelX}px, ${labelY}px)` }}
          aria-label={data.accessibleName}
          aria-current={data.isSelected ? 'true' : undefined}
          data-uid={data.uid}
          onClick={() => data.onOpen?.(data.uid)}
        >
          {data.hasProblem ? <CircleAlert size={12} aria-hidden="true" /> : null}
          {data.label}
        </button>
      </ViewportPortal>
    </>
  );
}

const NODE_TYPES = {
  workflowStep: WorkflowStepNode,
};

const EDGE_TYPES = {
  workflowTransition: WorkflowTransitionEdge,
};

const NO_PROBLEMS: ReadonlySet<string> = new Set();

/** Colunas mais afastadas na edição: entre duas caixas cabe um rótulo de seta. */
const EDIT_COL_GAP = 400;
/** Medida da caixa antes de o React Flow medi-la (largura mínima e altura comum). */
const DEFAULT_NODE_SIZE = { width: 220, height: 92 };
/** Abertura do modo de edição: as três primeiras colunas, sem descer abaixo deste zoom. */
const EDIT_FIT_COLUMNS = 3;
/** Abaixo disto, o rótulo de seta (13 px) fica pequeno demais para ler na abertura. */
const EDIT_MIN_ZOOM = 0.75;
const READ_FIT = { padding: 0.2 };

/** Textos do React Flow para leitores de tela, em português (o padrão é inglês). */
const ARIA_LABELS: Partial<AriaLabelConfig> = {
  // O Enter do React Flow só seleciona (não chama `onSelectStep`): a descrição não promete ação.
  'node.a11yDescription.default': 'Etapa do desenho do fluxo.',
  'node.a11yDescription.keyboardDisabled': 'Etapa do desenho do fluxo.',
  // A direção vem em inglês ("up", "left"); as caixas não se movem, mas a frase fica sem ela.
  'node.a11yDescription.ariaLiveMessage': ({ x, y }) => `Etapa movida para x ${x}, y ${y}.`,
  'edge.a11yDescription.default': 'Transição do desenho do fluxo.',
  'controls.ariaLabel': 'Controles do diagrama',
  'controls.zoomIn.ariaLabel': 'Aproximar',
  'controls.zoomOut.ariaLabel': 'Afastar',
  'controls.fitView.ariaLabel': 'Ajustar à tela',
  'controls.interactive.ariaLabel': 'Travar ou destravar o diagrama',
  'minimap.ariaLabel': 'Miniatura do diagrama',
  'handle.ariaLabel': 'Ponto de ligação',
};

const MANUAL_COLOR = '#0057b8';
const AUTO_COLOR = '#64748b';

export interface WorkflowDiagramProps {
  steps: readonly DiagramStepNode[];
  transitions: readonly DiagramTransitionEdge[];
  currentStepId?: string | null;
  visitedStepIds?: readonly string[];
  /** Modo de leitura com seleção: destaque pela chave da etapa. */
  selectedStepKey?: string | null;
  onSelectStep?: (stepKey: string) => void;
  height?: number;
  ariaLabel?: string;
  /**
   * Modo de edição: caixas e rótulos de seta viram botões que abrem o item pelo `uid` (quando
   * `onOpenStep`/`onOpenTransition` existem), e o foco próprio do React Flow é desligado (uma
   * parada de Tab por item).
   */
  editable?: boolean;
  /** Item aberto no painel, destacado no desenho (modo de edição). */
  selected?: BuilderTarget | null;
  /** `uid`s de etapas e transições com problema. */
  problemUids?: ReadonlySet<string>;
  onOpenStep?: (uid: string) => void;
  onOpenTransition?: (uid: string) => void;
  /** Mostra "+ Etapa" antes do desenho (modo de edição). */
  onAddStep?: () => void;
}

type NodeOptions = Pick<
  WorkflowDiagramProps,
  'currentStepId' | 'selectedStepKey' | 'onSelectStep' | 'editable' | 'selected' | 'onOpenStep'
> & { visited: ReadonlySet<string>; problemUids: ReadonlySet<string> };

/** Caixas do React Flow, com o `uid` como id e a posição do desenho automático. */
function buildStepNodes(
  steps: readonly DiagramStepNode[],
  positions: ReadonlyMap<string, { x: number; y: number }>,
  options: NodeOptions,
): StepFlowNode[] {
  const { editable, selected, selectedStepKey, onSelectStep, currentStepId, visited } = options;
  const onOpen = editable ? options.onOpenStep : undefined;
  return steps.map((step) => ({
    id: step.uid,
    type: 'workflowStep',
    position: positions.get(step.uid) ?? { x: 0, y: 0 },
    draggable: false,
    selectable: !editable && Boolean(onSelectStep),
    // Na edição o nó não é selecionável nem arrastável, e o React Flow lhe dá `pointer-events:
    // none`: o clique de mouse no botão de dentro cairia no fundo do desenho.
    style: editable ? { pointerEvents: 'all' } : undefined,
    // O React Flow fixa "node" (inglês) como papel; na edição, quem fala é o botão de dentro.
    domAttributes: { 'aria-roledescription': editable ? undefined : 'etapa' },
    data: {
      step,
      isCurrent: Boolean(
        currentStepId && (step.id === currentStepId || step.key === currentStepId),
      ),
      isVisited: visited.has(step.id) || visited.has(step.key),
      isSelected: editable
        ? selected?.kind === 'step' && selected.uid === step.uid
        : selectedStepKey === step.key,
      selectable: Boolean(onOpen) || (!editable && Boolean(onSelectStep)),
      hasProblem: options.problemUids.has(step.uid),
      onOpen,
    },
  }));
}

type EdgeOptions = Pick<WorkflowDiagramProps, 'editable' | 'selected' | 'onOpenTransition'> & {
  problemUids: ReadonlySet<string>;
  /** Posição e medida das caixas, para colocar os rótulos (só no modo de edição). */
  boxes?: ReadonlyMap<string, Box>;
};

/** Rótulo visível da seta: a automática leva o prazo, se o rótulo ainda não o diz. */
function transitionLabel(t: DiagramTransitionEdge): string {
  if (t.trigger !== 'auto_timeout' || !t.autoAfterDays) return t.label;
  const days = plural(t.autoAfterDays, 'dia', 'dias');
  return t.label.endsWith(`(${days})`) ? t.label : `${t.label} (${days})`;
}

/**
 * Setas do React Flow. Transição apontando para etapa que não existe mais não tem onde ser
 * desenhada e fica de fora (o índice do montador a lista).
 */
function buildTransitionEdges(
  steps: readonly DiagramStepNode[],
  transitions: readonly DiagramTransitionEdge[],
  { editable, selected, onOpenTransition, problemUids, boxes }: EdgeOptions,
): Edge[] {
  const byKey = new Map(steps.map((step) => [step.key, step]));
  const placements = boxes
    ? placeEdgeLabels(
        transitions.flatMap((t) => {
          const source = boxes.get(byKey.get(t.fromStepKey)?.uid ?? '');
          const target = boxes.get(byKey.get(t.toStepKey)?.uid ?? '');
          return source && target ? [{ uid: t.uid, source, target, text: transitionLabel(t) }] : [];
        }),
        [...boxes.values()],
      )
    : null;
  // Etapa aberta no painel: as setas dela ficam fortes e as outras apagam, para ler de onde ela
  // vem e para onde vai sem seguir linha por linha no feixe (A325).
  const focusUid = selected?.kind === 'step' ? selected.uid : null;
  return transitions.flatMap((t): Edge[] => {
    const from = byKey.get(t.fromStepKey);
    const to = byKey.get(t.toStepKey);
    if (!from || !to) return [];
    const isAuto = t.trigger !== 'manual';
    const related = focusUid === null || from.uid === focusUid || to.uid === focusUid;
    const label = transitionLabel(t);
    const name = `Transição ${label}, de ${from.name} para ${to.name}`;
    const common = {
      id: t.uid,
      source: from.uid,
      target: to.uid,
      // Sem `animated`: o tracejado e o prazo no rótulo já marcam a automática, e a animação
      // do React Flow roda sem parar, sem respeitar "reduzir movimento".
      markerEnd: { type: MarkerType.ArrowClosed, color: isAuto ? '#475569' : MANUAL_COLOR },
      style: {
        stroke: isAuto ? AUTO_COLOR : MANUAL_COLOR,
        strokeWidth: focusUid !== null && related ? 2.5 : 1.75,
        strokeDasharray: isAuto ? '5 4' : undefined,
        opacity: related ? 1 : 0.18,
      },
    };
    if (editable && onOpenTransition) {
      const hasProblem = problemUids.has(t.uid);
      const problemText = hasProblem ? ', Corrigir' : '';
      const edge: TransitionFlowEdge = {
        ...common,
        type: 'workflowTransition',
        selectable: false,
        // A seta é só desenho, fora da árvore de acessibilidade: quem fala é o botão do rótulo,
        // em outra camada. O nome em português evita o "Edge from…" padrão do React Flow.
        ariaLabel: name,
        domAttributes: { 'aria-hidden': true, 'aria-roledescription': undefined },
        data: {
          uid: t.uid,
          label,
          accessibleName: `${name}${problemText}`,
          placement: placements?.get(t.uid),
          isSelected: selected?.kind === 'transition' && selected.uid === t.uid,
          hasProblem,
          dimmed: !related,
          onOpen: onOpenTransition,
        },
      };
      return [edge];
    }
    return [
      {
        ...common,
        label,
        ariaLabel: name,
        domAttributes: { 'aria-roledescription': 'transição' },
        labelStyle: {
          fill: '#0f172a',
          fontSize: 11,
          fontWeight: 600,
          fontFamily: 'Source Sans 3, system-ui, sans-serif',
        },
        labelBgStyle: { fill: '#ffffff', fillOpacity: 0.92 },
        labelBgPadding: [6, 3] as [number, number],
        labelBgBorderRadius: 4,
      },
    ];
  });
}

function ProgressLegend() {
  return (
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
  );
}

type Size = { width: number; height: number };

/**
 * Guarda a medida de cada caixa que o React Flow informa. Ele descarta a medida quando o objeto
 * do nó muda (nós remontados a cada render) e esconde a caixa até medir de novo; devolver a
 * medida mantém a caixa visível e focável.
 */
function useMeasuredSizes(nodeIds: readonly string[]) {
  const [sizes, setSizes] = useState<ReadonlyMap<string, Size>>(() => new Map());
  // O React Flow 13 entrega um `NodeChangeset`, consultado por nó.
  const onNodesChange = useCallback(
    (changes: NodeChangeset) => {
      const measured = nodeIds.flatMap((id) =>
        changes
          .getForNode(id)
          .flatMap((change) =>
            change.type === 'dimensions' && change.dimensions
              ? [{ id, size: change.dimensions }]
              : [],
          ),
      );
      if (measured.length === 0) return;
      setSizes((prev) => {
        const changed = measured.filter(({ id, size }) => {
          const old = prev.get(id);
          return !old || old.width !== size.width || old.height !== size.height;
        });
        if (changed.length === 0) return prev;
        const next = new Map(prev);
        for (const { id, size } of changed) next.set(id, size);
        return next;
      });
    },
    [nodeIds],
  );
  return [sizes, onNodesChange] as const;
}

/**
 * Grafo de etapas em React Flow, no design system do Alô Cidadão. No modo de leitura só mostra o
 * fluxo; no modo de edição (`editable`) é por ele que se abrem as etapas e as transições.
 */
export function WorkflowDiagram(props: WorkflowDiagramProps) {
  const {
    steps,
    transitions,
    currentStepId,
    visitedStepIds = [],
    selectedStepKey,
    onSelectStep,
    height = 380,
    ariaLabel = 'Desenho do fluxo',
    editable = false,
    selected = null,
    problemUids = NO_PROBLEMS,
    onOpenStep,
    onOpenTransition,
    onAddStep,
  } = props;
  const visited = useMemo(() => new Set(visitedStepIds), [visitedStepIds]);
  const nodeIds = useMemo(() => steps.map((step) => step.uid), [steps]);
  const [sizes, onNodesChange] = useMeasuredSizes(nodeIds);
  const positions = useMemo(
    () => computeWorkflowLayout(steps, transitions, editable ? EDIT_COL_GAP : undefined),
    [steps, transitions, editable],
  );
  // Caixas no desenho (posição e medida), para os rótulos de seta não cobrirem nenhuma.
  const boxes = useMemo(() => {
    if (!editable) return undefined;
    const map = new Map<string, Box>();
    for (const [uid, position] of positions) {
      const size = sizes.get(uid) ?? DEFAULT_NODE_SIZE;
      map.set(uid, { ...position, ...size });
    }
    return map;
  }, [editable, positions, sizes]);
  const nodes = useMemo(
    () =>
      buildStepNodes(steps, positions, {
        currentStepId,
        selectedStepKey,
        onSelectStep,
        editable,
        selected,
        onOpenStep,
        visited,
        problemUids,
      }),
    [
      steps,
      positions,
      currentStepId,
      selectedStepKey,
      onSelectStep,
      editable,
      selected,
      onOpenStep,
      visited,
      problemUids,
    ],
  );
  // Sem a medida, o React Flow esconde a caixa até medi-la de novo: o foco devolvido a ela
  // (ao fechar o painel) cairia num elemento oculto.
  const sizedNodes = useMemo(
    () =>
      nodes.map((node) => {
        const measured = sizes.get(node.id);
        return measured ? { ...node, measured } : node;
      }),
    [nodes, sizes],
  );
  const edges = useMemo(
    () =>
      buildTransitionEdges(steps, transitions, {
        editable,
        selected,
        onOpenTransition,
        problemUids,
        boxes,
      }),
    [steps, transitions, editable, selected, onOpenTransition, problemUids, boxes],
  );
  const keyByUid = useMemo(() => new Map(steps.map((step) => [step.uid, step.key])), [steps]);
  const selectByNode =
    !editable && onSelectStep
      ? (_event: unknown, node: { id: string }) => {
          const key = keyByUid.get(node.id);
          if (key) onSelectStep(key);
        }
      : undefined;

  const areaRef = useRef<HTMLDivElement>(null);
  // Na edição, a abertura enquadra o começo do fluxo num zoom em que o texto se lê: o fluxo
  // inteiro, com as colunas afastadas, ficaria pequeno demais. "Ajustar à tela" mostra tudo.
  const fitViewOptions = useMemo(() => {
    if (!editable || positions.size === 0) return READ_FIT;
    const left = Math.min(...[...positions.values()].map((p) => p.x));
    const start = [...positions]
      .filter(([, p]) => p.x <= left + (EDIT_FIT_COLUMNS - 1) * EDIT_COL_GAP)
      .map(([id]) => ({ id }));
    return { padding: 0.15, minZoom: EDIT_MIN_ZOOM, nodes: start };
    // Só na montagem conta: o React Flow enquadra uma vez, na primeira medida.
  }, [editable, positions]);

  return (
    <div className={styles.container} role="region" aria-label={ariaLabel}>
      {/* Antes do desenho, para vir primeiro no Tab: dentro do React Flow, ficava depois de tudo. */}
      {editable && onAddStep ? (
        <div className={styles.toolbar}>
          <button
            type="button"
            className={styles.addStep}
            aria-label="Adicionar etapa"
            data-add-step=""
            onClick={onAddStep}
          >
            <Plus size={15} aria-hidden="true" />
            Etapa
          </button>
        </div>
      ) : null}
      <div ref={areaRef} style={{ width: '100%', height }}>
        <ReactFlow
          nodes={sizedNodes}
          onNodesChange={onNodesChange}
          edges={edges}
          nodeTypes={NODE_TYPES}
          edgeTypes={EDGE_TYPES}
          fitView
          fitViewOptions={fitViewOptions}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={!editable}
          edgesFocusable={!editable}
          elementsSelectable={!editable && Boolean(onSelectStep)}
          panOnScroll
          proOptions={{ hideAttribution: true }}
          ariaLabelConfig={ARIA_LABELS}
          onNodeClick={selectByNode}
        >
          <Background color="#cbd5e1" gap={18} size={1} />
          <Controls showInteractive={false} />
          {editable ? <KeepInView areaRef={areaRef} selectedUid={selected?.uid ?? null} /> : null}
        </ReactFlow>
      </div>
      {currentStepId || visitedStepIds.length > 0 ? <ProgressLegend /> : null}
    </div>
  );
}
