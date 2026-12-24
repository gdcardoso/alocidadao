import { WORKFLOW_STEP_TYPE_LABELS, type StepPosition } from '@alocidadao/shared';
import {
  useCallback,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useState,
  type ReactNode,
  type Ref,
} from 'react';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import type { DiagramStepNode, DiagramTransitionEdge } from '../layout';
import { WorkflowDiagram } from '../WorkflowDiagram';
import { StepPanel, TransitionPanel } from './BuilderPanels';
import styles from './FlowBuilder.module.css';
import { FlowIndex } from './FlowIndex';
import type { FormGraph, FormItem, KeyedStep, KeyedTransition } from './form-graph';
import {
  addExit,
  anchorOf,
  duplicateStep,
  itemByUid,
  sameAnchor,
  uidByAnchor,
  type ItemAnchor,
  linkedTransitionCount,
  removeStep,
  removeTransition,
} from './graph-ops';
import { plural, REMOVED_STEP, stepPhrase, stepTitle, transitionTitle } from './labels';
import { problemsOf, problemUids, type BuilderTarget, type GraphProblem } from './problems';
import { useBuilderFocus, type FocusRequest, type Origin } from './use-builder-focus';

export type BuilderStep = KeyedStep & { isInitial: boolean; position: StepPosition };
export type BuilderTransition = KeyedTransition &
  Pick<DiagramTransitionEdge, 'trigger' | 'autoAfterDays'>;

/** O que os campos de um item recebem além dele: o problema de cada campo, para mostrar junto. */
export interface FieldContext {
  problemFor: (field: string) => string | undefined;
}

export interface FlowBuilderHandle {
  /**
   * Abre o item vindo de fora (ex.: um problema do aviso geral) e põe o foco no painel. Ao
   * fechar, o foco volta ao elemento que estava focado quando o item foi aberto.
   */
  open: (target: BuilderTarget) => void;
}

export interface FlowBuilderProps<S extends BuilderStep, T extends BuilderTransition> {
  graph: FormGraph<S, T>;
  /**
   * Recebe cada mudança do montador, uma chamada por ação. Duplicar e criar saída calculam o
   * resultado a partir do `graph` desta renderização (o `uid` novo precisa ser conhecido para
   * abrir o painel), então o updater deve ser aplicado sobre esse mesmo estado, como faz o
   * `updateForm` das páginas, e não guardado para depois.
   */
  onChange: (updater: (prev: FormGraph<S, T>) => FormGraph<S, T>) => void;
  /** Rascunho: cria, duplica, remove e liga. Fora dele, o painel só mostra. */
  editable: boolean;
  problems: readonly GraphProblem[];
  /** Etapa nova com os padrões do editor. */
  newStep: (graph: FormGraph<S, T>) => FormItem<S>;
  /** Transição nova entre duas etapas, com os padrões do editor. */
  newTransition: (graph: FormGraph<S, T>, fromStepKey: string, toStepKey: string) => FormItem<T>;
  /** Caixa do diagrama da etapa (com o rótulo da secretaria de cada editor). */
  toDiagramStep: (step: FormItem<S>) => DiagramStepNode;
  renderStepFields: (step: FormItem<S>, index: number, context: FieldContext) => ReactNode;
  renderTransitionFields: (
    transition: FormItem<T>,
    index: number,
    context: FieldContext,
  ) => ReactNode;
  openRef?: Ref<FlowBuilderHandle>;
  diagramHeight?: number;
  diagramLabel?: string;
  /** Quando a mudança passa a valer, dito nas confirmações de remover (rascunho ou versão nova). */
  commitHint?: string;
}

/** Item aberto e para onde o foco volta ao fechá-lo. */
interface Opened {
  target: BuilderTarget;
  returnFocus: FocusRequest;
  /** Chave do item aberto, mantida em dia: reencontra o item quando o `uid` muda ao salvar. */
  anchor?: ItemAnchor | null;
}

/** O mesmo pedido de foco, com o `uid` antigo trocado pelo novo. */
function retargetFocus(focus: FocusRequest, from: string, to: string): FocusRequest {
  if (focus.to === 'item' && focus.uid === from) return { ...focus, uid: to };
  if (focus.to === 'element')
    return { ...focus, fallback: retargetFocus(focus.fallback, from, to) };
  return focus;
}

/**
 * Mantém o item aberto depois de salvar: a API regrava etapas e transições, e o formulário volta
 * com ids novos. Guarda a chave do item enquanto ele existe e, se o `uid` some, troca pelo do item
 * com a mesma chave. Antes da pintura, para o painel não piscar vazio.
 */
function useKeepOpened<S extends BuilderStep, T extends BuilderTransition>(
  graph: FormGraph<S, T>,
  opened: Opened | null,
  setOpened: (update: (prev: Opened | null) => Opened | null) => void,
) {
  useLayoutEffect(() => {
    if (!opened) return;
    const { kind, uid } = opened.target;
    const anchor = anchorOf(graph, kind, uid);
    if (anchor) {
      if (!sameAnchor(anchor, opened.anchor ?? null)) {
        setOpened((prev) => (prev ? { ...prev, anchor } : prev));
      }
      return;
    }
    const next = opened.anchor ? uidByAnchor(graph, opened.anchor) : null;
    if (!next) return;
    setOpened((prev) =>
      prev
        ? {
            ...prev,
            target: { ...prev.target, uid: next },
            returnFocus: retargetFocus(prev.returnFocus, uid, next),
          }
        : prev,
    );
  }, [graph, opened, setOpened]);
}

/**
 * Montador de fluxo dos dois editores (workflow da prefeitura e template): diagrama acionável,
 * painel do item aberto ao lado e índice compacto embaixo. Guarda a seleção e o foco; o
 * formulário é da página, que recebe as mudanças por `onChange` e desenha os campos.
 */
export function FlowBuilder<S extends BuilderStep, T extends BuilderTransition>(
  props: FlowBuilderProps<S, T>,
) {
  const { graph, editable, problems, openRef, diagramHeight = 420 } = props;
  const { rootRef, requestFocus } = useBuilderFocus();
  const [opened, setOpened] = useState<Opened | null>(null);
  const [confirming, setConfirming] = useState<BuilderTarget | null>(null);
  // A contagem muda o texto mesmo quando a frase se repete (duas etapas criadas seguidas): sem
  // mudança no DOM, o leitor de tela não lê de novo.
  const [announcement, setAnnouncement] = useState({ text: '', count: 0 });
  const announce = useCallback(
    (text: string) => setAnnouncement((prev) => ({ text, count: prev.count + 1 })),
    [],
  );

  const open = useCallback(
    (target: BuilderTarget, origin: Origin, focus: FocusRequest) => {
      setOpened({ target, returnFocus: { to: 'item', uid: target.uid, origin } });
      requestFocus(focus);
    },
    [requestFocus],
  );

  useImperativeHandle(
    openRef,
    () => ({
      open: (target) => {
        const active = document.activeElement;
        const fallback: FocusRequest = { to: 'item', uid: target.uid, origin: 'other' };
        setOpened({
          target,
          returnFocus:
            active instanceof HTMLElement && active !== document.body
              ? { to: 'element', element: active, fallback }
              : fallback,
        });
        requestFocus({ to: 'panel' });
      },
    }),
    [requestFocus],
  );

  const openStepFromDiagram = useCallback(
    (uid: string) => open({ kind: 'step', uid }, 'diagram', { to: 'panel' }),
    [open],
  );
  const openTransitionFromDiagram = useCallback(
    (uid: string) => open({ kind: 'transition', uid }, 'diagram', { to: 'panel' }),
    [open],
  );

  const close = () => {
    setOpened(null);
    setConfirming(null);
    requestFocus(opened?.returnFocus ?? { to: 'add' });
  };

  const actions = useBuilderActions(props, {
    open,
    announce,
    afterRemove: (focus) => {
      setConfirming(null);
      setOpened(null);
      requestFocus(focus);
    },
  });

  useKeepOpened(graph, opened, setOpened);
  const view = useBuilderView(graph, problems, props.toDiagramStep);
  const current = opened ? itemByUid(graph, opened.target.kind, opened.target.uid) : null;
  const selected = current ? opened!.target : null;

  return (
    <div className={styles.builder} ref={rootRef}>
      <div className={styles.workspace}>
        <WorkflowDiagram
          steps={view.diagramSteps}
          transitions={view.diagramTransitions}
          height={diagramHeight}
          ariaLabel={props.diagramLabel ?? 'Desenho do fluxo'}
          editable
          selected={selected}
          problemUids={view.problemUids}
          onOpenStep={openStepFromDiagram}
          onOpenTransition={openTransitionFromDiagram}
          onAddStep={editable ? actions.addStep : undefined}
        />
        {selected && current ? (
          <OpenPanel
            // Uma instância por item: estado local (saída em criação, campos da página) não
            // passa de uma etapa para outra.
            key={`${selected.kind}:${selected.uid}`}
            builder={props}
            view={view}
            target={selected}
            index={current.index}
            confirming={confirming !== null}
            onClose={close}
            onConfirmRemove={() => setConfirming(selected)}
            open={open}
            actions={actions}
          />
        ) : (
          <p className={styles.panelEmpty}>
            {editable ? 'Nenhum item aberto. Para criar, use "+ Etapa".' : 'Nenhum item aberto.'}
          </p>
        )}
      </div>
      <FlowIndex
        steps={view.indexSteps}
        transitions={view.indexTransitions}
        selected={selected}
        onOpen={(target) => open(target, 'index', { to: 'panel' })}
        onAddStep={editable ? actions.addStep : undefined}
      />
      <p className={styles.srOnly} role="status" aria-live="polite">
        {announcement.text}
        {announcement.count % 2 === 1 ? '\u00a0' : ''}
      </p>
      {confirming ? (
        <RemoveConfirm
          graph={graph}
          target={confirming}
          commitHint={props.commitHint ?? 'A mudança só vale quando o rascunho for salvo.'}
          onConfirm={() => actions.remove(confirming)}
          // O `Dialog` devolve o foco a "Remover", que abriu a confirmação.
          onClose={() => setConfirming(null)}
        />
      ) : null}
    </div>
  );
}

interface ActionHooks {
  open: (target: BuilderTarget, origin: Origin, focus: FocusRequest) => void;
  announce: (text: string) => void;
  afterRemove: (focus: FocusRequest) => void;
}

/** Criar, duplicar, ligar e remover: muda o grafo, anuncia e diz o que abrir e focar. */
function useBuilderActions<S extends BuilderStep, T extends BuilderTransition>(
  { graph, onChange, newStep, newTransition }: FlowBuilderProps<S, T>,
  { open, announce, afterRemove }: ActionHooks,
) {
  const addStep = () => {
    const item = newStep(graph);
    onChange((prev) => ({ ...prev, steps: [...prev.steps, item] }));
    announce(`${stepPhrase(item.name)} criada.`);
    open({ kind: 'step', uid: item.uid }, 'other', { to: 'panel-field' });
  };

  const duplicate = (uid: string) => {
    const result = duplicateStep(graph, uid);
    if (!result) return;
    const copy = result.graph.steps.find((s) => s.uid === result.copyUid);
    onChange(() => result.graph);
    announce(`${stepPhrase(copy?.name ?? '')} criada.`);
    open({ kind: 'step', uid: result.copyUid }, 'other', { to: 'panel' });
  };

  const createExit = (fromUid: string, toUid: string) => {
    const result = addExit(graph, fromUid, toUid, newTransition);
    if (!result) return;
    const to = graph.steps.find((s) => s.uid === toUid);
    onChange(() => result.graph);
    announce(`Saída para ${stepTitle(to?.name ?? '')} criada.`);
    open({ kind: 'transition', uid: result.transitionUid }, 'other', { to: 'panel-field' });
  };

  const remove = (target: BuilderTarget) => {
    if (target.kind === 'step') {
      const step = graph.steps.find((s) => s.uid === target.uid);
      if (!step) return afterRemove({ to: 'add' });
      const linked = linkedTransitionCount(graph, step.uid);
      onChange((prev) => removeStep(prev, step.uid));
      const withLinks = linked > 0 ? `, com ${plural(linked, 'transição', 'transições')}` : '';
      announce(`${stepPhrase(step.name)} removida${withLinks}.`);
      return afterRemove({ to: 'add' });
    }
    const transition = graph.transitions.find((t) => t.uid === target.uid);
    if (!transition) return afterRemove({ to: 'add' });
    const from = graph.steps.find((s) => s.key === transition.fromStepKey);
    onChange((prev) => removeTransition(prev, transition.uid));
    announce(`Transição ${transitionTitle(transition.label)} removida.`);
    afterRemove(from ? { to: 'item', uid: from.uid, origin: 'diagram' } : { to: 'add' });
  };

  return { addStep, duplicate, createExit, remove };
}

type BuilderView = ReturnType<typeof useBuilderView>;

/** Painel do item aberto, etapa ou transição, com os campos da página. */
function OpenPanel<S extends BuilderStep, T extends BuilderTransition>({
  builder,
  view,
  target,
  index,
  confirming,
  onClose,
  onConfirmRemove,
  open,
  actions,
}: {
  builder: FlowBuilderProps<S, T>;
  view: BuilderView;
  target: BuilderTarget;
  index: number;
  confirming: boolean;
  onClose: () => void;
  onConfirmRemove: () => void;
  open: ActionHooks['open'];
  actions: ReturnType<typeof useBuilderActions<S, T>>;
}) {
  const { graph, problems, editable } = builder;
  const fieldContext: FieldContext = {
    problemFor: (field) =>
      problems.find((p) => p.target?.uid === target.uid && p.target.field === field)?.message,
  };
  const common = {
    problems: problemsOf(problems, target.uid),
    editable,
    onClose,
    escapeDisabled: confirming,
    onRemove: onConfirmRemove,
  };

  if (target.kind === 'step') {
    const step = graph.steps[index]!;
    return (
      <StepPanel
        {...common}
        name={step.name}
        canRemove={graph.steps.length > 1}
        onDuplicate={() => actions.duplicate(step.uid)}
        fields={builder.renderStepFields(step, index, fieldContext)}
        exits={{
          exits: view.exitsOf(step.key),
          targets: view.stepTargets.filter((t) => t.uid !== step.uid),
          onOpenTransition: (uid) => open({ kind: 'transition', uid }, 'exit', { to: 'panel' }),
          onCreateExit: (toUid) => actions.createExit(step.uid, toUid),
        }}
      />
    );
  }
  const transition = graph.transitions[index]!;
  const from = graph.steps.find((s) => s.key === transition.fromStepKey);
  return (
    <TransitionPanel
      {...common}
      label={transition.label}
      fromName={from ? from.name : null}
      onBack={() => from && open({ kind: 'step', uid: from.uid }, 'other', { to: 'panel' })}
      fields={builder.renderTransitionFields(transition, index, fieldContext)}
    />
  );
}

/** Dados derivados do grafo para o diagrama, o índice e as saídas da etapa. */
function useBuilderView<S extends BuilderStep, T extends BuilderTransition>(
  graph: FormGraph<S, T>,
  problems: readonly GraphProblem[],
  toDiagramStep: (step: FormItem<S>) => DiagramStepNode,
) {
  return useMemo(() => {
    const withProblem = problemUids(problems);
    const nameByKey = new Map(graph.steps.map((s) => [s.key, stepTitle(s.name)]));
    // O nome vem do formulário, não da página: etapa sem nome é "Etapa sem nome" em todo lugar.
    const diagramSteps = graph.steps.map((s) => ({ ...toDiagramStep(s), name: s.name }));
    const diagramTransitions: DiagramTransitionEdge[] = graph.transitions.map((t) => ({
      id: t.uid,
      uid: t.uid,
      key: t.key,
      // O mesmo texto no desenho, no índice e no painel ("Transição sem rótulo", não a chave).
      label: transitionTitle(t.label),
      fromStepKey: t.fromStepKey,
      toStepKey: t.toStepKey,
      trigger: t.trigger,
      autoAfterDays: t.autoAfterDays,
    }));
    const indexSteps = diagramSteps.map((step) => ({
      uid: step.uid,
      name: stepTitle(step.name),
      meta: [WORKFLOW_STEP_TYPE_LABELS[step.stepType], step.stationLabel]
        .filter(Boolean)
        .join(' · '),
      hasProblem: withProblem.has(step.uid),
    }));
    const indexTransitions = graph.transitions.map((t) => ({
      uid: t.uid,
      label: transitionTitle(t.label),
      fromName: nameByKey.get(t.fromStepKey) ?? REMOVED_STEP,
      toName: nameByKey.get(t.toStepKey) ?? REMOVED_STEP,
      hasProblem: withProblem.has(t.uid),
    }));
    return {
      problemUids: withProblem,
      diagramSteps,
      diagramTransitions,
      indexSteps,
      indexTransitions,
      stepTargets: graph.steps.map((s) => ({ uid: s.uid, name: stepTitle(s.name) })),
      exitsOf: (stepKey: string) =>
        graph.transitions
          .filter((t) => t.fromStepKey === stepKey)
          .map((t) => ({
            uid: t.uid,
            label: transitionTitle(t.label),
            toName: nameByKey.get(t.toStepKey) ?? REMOVED_STEP,
            hasProblem: withProblem.has(t.uid),
          })),
    };
  }, [graph, problems, toDiagramStep]);
}

function RemoveConfirm<S extends BuilderStep, T extends BuilderTransition>({
  graph,
  target,
  commitHint,
  onConfirm,
  onClose,
}: {
  graph: FormGraph<S, T>;
  commitHint: string;
  target: BuilderTarget;
  onConfirm: () => void;
  onClose: () => void;
}) {
  if (target.kind === 'step') {
    const step = graph.steps.find((s) => s.uid === target.uid);
    const linked = linkedTransitionCount(graph, target.uid);
    return (
      <ConfirmDialog
        title={`Remover a etapa ${stepTitle(step?.name ?? '')}?`}
        text={
          linked > 0
            ? `${plural(linked, 'transição ligada', 'transições ligadas')} a ela ${
                linked === 1 ? 'também será removida' : 'também serão removidas'
              }. ${commitHint}`
            : `Nenhuma transição está ligada a ela. ${commitHint}`
        }
        confirmLabel="Remover etapa"
        tone="danger"
        onConfirm={onConfirm}
        onClose={onClose}
      />
    );
  }
  const transition = graph.transitions.find((t) => t.uid === target.uid);
  return (
    <ConfirmDialog
      title={`Remover a transição ${transitionTitle(transition?.label ?? '')}?`}
      text={`A seta some do fluxo. ${commitHint}`}
      confirmLabel="Remover transição"
      tone="danger"
      onConfirm={onConfirm}
      onClose={onClose}
    />
  );
}
