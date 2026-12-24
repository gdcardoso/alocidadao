import type { StepPosition } from '@alocidadao/shared';

export interface DiagramStepNode {
  id: string;
  /** Id estável do item do formulário: a chave muda enquanto se digita o nome de uma etapa nova. */
  uid: string;
  key: string;
  name: string;
  stepType: 'review' | 'field' | 'citizen' | 'final';
  stationLabel: string | null;
  publicStatus: string;
  slaDays: number | null;
  isInitial: boolean;
  visibleToCitizen: boolean;
  position?: StepPosition;
}

export interface DiagramTransitionEdge {
  id: string;
  uid: string;
  key: string;
  label: string;
  fromStepKey: string;
  toStepKey: string;
  trigger: string;
  autoAfterDays: number | null;
}

const COL_GAP = 290;
const ROW_GAP = 148;

/**
 * Calcula posições (x, y) determinísticas esquerda->direita via BFS a partir da etapa inicial,
 * tolerando ciclos (loops) e etapas desconectadas. Se todas as etapas já possuem posição explícita
 * e distinta, preserva essas coordenadas. O resultado é indexado pelo `uid` da etapa.
 */
export function computeWorkflowLayout(
  steps: readonly DiagramStepNode[],
  transitions: readonly DiagramTransitionEdge[],
  /** Distância entre colunas: o modo de edição usa mais, para os rótulos de seta caberem. */
  colGap: number = COL_GAP,
): Map<string, { x: number; y: number }> {
  const result = new Map<string, { x: number; y: number }>();
  if (steps.length === 0) return result;

  const hasValidPositions =
    steps.every((s) => s.position !== null && s.position !== undefined) &&
    new Set(steps.map((s) => `${s.position!.x}:${s.position!.y}`)).size === steps.length;
  if (hasValidPositions) {
    for (const s of steps) {
      result.set(s.uid, { x: s.position!.x, y: s.position!.y });
    }
    return result;
  }

  const adj = new Map<string, string[]>();
  for (const s of steps) adj.set(s.key, []);
  for (const t of transitions) {
    const list = adj.get(t.fromStepKey);
    if (list && !list.includes(t.toStepKey)) list.push(t.toStepKey);
  }

  const depth = new Map<string, number>();
  const initial = steps.find((s) => s.isInitial) ?? steps[0]!;
  const queue: string[] = [initial.key];
  depth.set(initial.key, 0);

  while (queue.length > 0) {
    const key = queue.shift()!;
    const currentDepth = depth.get(key) ?? 0;
    for (const next of adj.get(key) ?? []) {
      if (!depth.has(next)) {
        depth.set(next, currentDepth + 1);
        queue.push(next);
      }
    }
  }

  const maxDepth = Math.max(0, ...depth.values());
  for (const s of steps) {
    if (!depth.has(s.key)) {
      depth.set(s.key, maxDepth + 1);
    }
  }

  const columns = new Map<number, DiagramStepNode[]>();
  for (const s of steps) {
    const col = depth.get(s.key) ?? 0;
    const list = columns.get(col) ?? [];
    list.push(s);
    columns.set(col, list);
  }

  for (const [col, colSteps] of columns.entries()) {
    const totalHeight = (colSteps.length - 1) * ROW_GAP;
    const startY = -totalHeight / 2;
    colSteps.forEach((step, index) => {
      result.set(step.uid, {
        x: col * colGap,
        y: Math.round(startY + index * ROW_GAP),
      });
    });
  }

  return result;
}
