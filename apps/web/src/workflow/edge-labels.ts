import { getBezierPath, Position } from '@xyflow/react';

/** Retângulo no plano do desenho (coordenadas do React Flow). */
export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface EdgeLabelInput {
  uid: string;
  source: Box;
  target: Box;
  text: string;
}

export interface LabelPlacement {
  /** Centro do rótulo. */
  x: number;
  y: number;
  /** O rótulo saiu do meio da curva para não cobrir outro rótulo nem uma caixa. */
  moved: boolean;
}

/** Medida estimada do botão do rótulo (13 px, peso 600, 9 px de respiro de cada lado). */
const CHAR_WIDTH = 7.8;
const LABEL_PADDING = 26;
const LABEL_HEIGHT = 28;
const GAP = 4;
/** Deslocamentos verticais tentados, do meio da curva para fora. */
const OFFSETS = [0, ...Array.from({ length: 10 }, (_, i) => (i + 1) * 30).flatMap((d) => [d, -d])];
/**
 * Lugares tentados, do mais perto para o mais longe: primeiro só na vertical (o rótulo fica na
 * curva), depois também para os lados. Só na vertical, num fluxo denso nenhum lugar ficava livre
 * e o rótulo voltava ao meio, por cima de outro ("Pen|Retomar execução|ria", A325).
 */
const CANDIDATES: readonly { dx: number; dy: number }[] = [
  ...OFFSETS.map((dy) => ({ dx: 0, dy })),
  ...[60, -60, 120, -120, 180, -180].flatMap((dx) => OFFSETS.map((dy) => ({ dx, dy }))),
];

export function labelSize(text: string) {
  return { width: Math.ceil(text.length * CHAR_WIDTH) + LABEL_PADDING, height: LABEL_HEIGHT };
}

/** Meio da curva padrão da seta, da alça direita da origem à alça esquerda do destino. */
export function curveMiddle(source: Box, target: Box): { x: number; y: number } {
  const [, x, y] = getBezierPath({
    sourceX: source.x + source.width,
    sourceY: source.y + source.height / 2,
    sourcePosition: Position.Right,
    targetX: target.x,
    targetY: target.y + target.height / 2,
    targetPosition: Position.Left,
  });
  return { x, y };
}

function overlaps(a: Box, b: Box) {
  return (
    a.x < b.x + b.width + GAP &&
    b.x < a.x + a.width + GAP &&
    a.y < b.y + b.height + GAP &&
    b.y < a.y + a.height + GAP
  );
}

/**
 * Posição de cada rótulo de seta. Parte do meio da curva e, se ali o rótulo cobriria uma caixa ou
 * outro rótulo (setas paralelas, seta de volta, caixas vizinhas), desce ou sobe aos poucos até
 * achar lugar livre. Determinístico: a ordem é pela posição e, no empate, pelo `uid`.
 */
export function placeEdgeLabels(
  inputs: readonly EdgeLabelInput[],
  nodes: readonly Box[],
): Map<string, LabelPlacement> {
  const anchored = inputs
    .map((input) => ({ ...input, anchor: curveMiddle(input.source, input.target) }))
    .toSorted(
      (a, b) => a.anchor.x - b.anchor.x || a.anchor.y - b.anchor.y || a.uid.localeCompare(b.uid),
    );
  const taken: Box[] = [...nodes];
  const result = new Map<string, LabelPlacement>();
  for (const { uid, text, anchor } of anchored) {
    const { width, height } = labelSize(text);
    const boxAt = ({ dx, dy }: { dx: number; dy: number }): Box => ({
      x: anchor.x + dx - width / 2,
      y: anchor.y + dy - height / 2,
      width,
      height,
    });
    // Sem lugar livre, o que cobre menos caixas e rótulos.
    const free = CANDIDATES.find((c) => !taken.some((box) => overlaps(boxAt(c), box)));
    const spot =
      free ??
      CANDIDATES.reduce(
        (best, c) => {
          const hits = taken.filter((box) => overlaps(boxAt(c), box)).length;
          return hits < best.hits ? { c, hits } : best;
        },
        { c: CANDIDATES[0]!, hits: Infinity },
      ).c;
    taken.push(boxAt(spot));
    result.set(uid, {
      x: anchor.x + spot.dx,
      y: anchor.y + spot.dy,
      moved: spot.dx !== 0 || spot.dy !== 0,
    });
  }
  return result;
}
