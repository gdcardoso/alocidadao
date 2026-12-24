import { WORKFLOW_ITEM_TEXT_MAX, type StepPosition } from '@alocidadao/shared';
import {
  newStepItem,
  type FormGraph,
  type FormItem,
  type KeyedStep,
  type KeyedTransition,
} from './form-graph';

/** Etapa ou transição do grafo pelo `uid`, com a posição dela na lista. */
export function itemByUid<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  kind: 'step' | 'transition',
  uid: string,
): { item: FormItem<S> | FormItem<T>; index: number } | null {
  const list: readonly (FormItem<S> | FormItem<T>)[] =
    kind === 'step' ? graph.steps : graph.transitions;
  const index = list.findIndex((item) => item.uid === uid);
  return index === -1 ? null : { item: list[index]!, index };
}

/**
 * O que identifica o item além do `uid`: a chave da etapa, ou a origem e a chave da transição.
 * Salvar regrava o grafo na API, e os ids voltam novos; a âncora reencontra o item aberto.
 */
export type ItemAnchor =
  { kind: 'step'; key: string } | { kind: 'transition'; fromStepKey: string; key: string };

export function anchorOf<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  kind: 'step' | 'transition',
  uid: string,
): ItemAnchor | null {
  if (kind === 'step') {
    const step = graph.steps.find((s) => s.uid === uid);
    return step ? { kind, key: step.key } : null;
  }
  const transition = graph.transitions.find((t) => t.uid === uid);
  return transition ? { kind, fromStepKey: transition.fromStepKey, key: transition.key } : null;
}

/** `uid` do item com a âncora dada, se houver um só (chave repetida não reencontra nada). */
export function uidByAnchor<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  anchor: ItemAnchor,
): string | null {
  const matches =
    anchor.kind === 'step'
      ? graph.steps.filter((s) => s.key === anchor.key)
      : graph.transitions.filter(
          (t) => t.fromStepKey === anchor.fromStepKey && t.key === anchor.key,
        );
  return matches.length === 1 ? matches[0]!.uid : null;
}

export function sameAnchor(a: ItemAnchor | null, b: ItemAnchor | null): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Nome da cópia: "<nome> (cópia)", sem passar do limite de caracteres do nome. */
export function copyName(name: string, max: number = WORKFLOW_ITEM_TEXT_MAX): string {
  const suffix = ' (cópia)';
  const base = name.trim();
  return `${base.slice(0, Math.max(0, max - suffix.length)).trimEnd()}${suffix}`;
}

/**
 * Duplica a etapa logo depois da original: leva os dados dela, com "<nome> (cópia)" e uma chave
 * nova livre. Não leva as transições, a marca de etapa inicial nem a posição salva no desenho, e a cópia
 * nunca nasce travada (é um item novo, que ainda não foi salvo).
 */
export function duplicateStep<
  S extends KeyedStep & { isInitial: boolean; position: StepPosition },
  T extends KeyedTransition,
>(graph: FormGraph<S, T>, uid: string): { graph: FormGraph<S, T>; copyUid: string } | null {
  const index = graph.steps.findIndex((s) => s.uid === uid);
  const original = graph.steps[index];
  if (!original) return null;
  const {
    uid: _uid,
    keyLocked: _keyLocked,
    panelAction: _panelAction,
    key: _key,
    ...fields
  } = original;
  const copy = newStepItem<S>(graph.steps, {
    ...fields,
    name: copyName(original.name),
    isInitial: false,
    position: null,
    // O TypeScript não reduz `Omit` sobre um genérico: os campos são os de `S` menos a chave.
  } as Omit<S, 'key'>);
  const steps = [...graph.steps.slice(0, index + 1), copy, ...graph.steps.slice(index + 1)];
  return { graph: { ...graph, steps }, copyUid: copy.uid };
}

/**
 * Cria a saída da etapa `fromUid` para a etapa `toUid` com a transição que `make` monta (os
 * padrões de cada editor), no fim da lista de transições.
 */
export function addExit<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  fromUid: string,
  toUid: string,
  make: (graph: FormGraph<S, T>, fromStepKey: string, toStepKey: string) => FormItem<T>,
): { graph: FormGraph<S, T>; transitionUid: string } | null {
  const from = graph.steps.find((s) => s.uid === fromUid);
  const to = graph.steps.find((s) => s.uid === toUid);
  if (!from || !to) return null;
  const transition = make(graph, from.key, to.key);
  return {
    graph: { ...graph, transitions: [...graph.transitions, transition] },
    transitionUid: transition.uid,
  };
}

/** Quantas transições saem da etapa ou chegam a ela (as que somem junto ao remover a etapa). */
export function linkedTransitionCount<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  stepUid: string,
): number {
  const step = graph.steps.find((s) => s.uid === stepUid);
  if (!step) return 0;
  return graph.transitions.filter((t) => t.fromStepKey === step.key || t.toStepKey === step.key)
    .length;
}

/** Remove a etapa e as transições que saem dela ou chegam a ela. */
export function removeStep<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  uid: string,
): FormGraph<S, T> {
  const step = graph.steps.find((s) => s.uid === uid);
  if (!step) return graph;
  return {
    ...graph,
    steps: graph.steps.filter((s) => s.uid !== uid),
    transitions: graph.transitions.filter(
      (t) => t.fromStepKey !== step.key && t.toStepKey !== step.key,
    ),
  };
}

/** Remove a transição. */
export function removeTransition<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  uid: string,
): FormGraph<S, T> {
  return { ...graph, transitions: graph.transitions.filter((t) => t.uid !== uid) };
}
