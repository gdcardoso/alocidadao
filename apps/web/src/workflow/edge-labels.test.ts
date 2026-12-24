import { describe, expect, it } from 'vitest';
import { curveMiddle, labelSize, placeEdgeLabels, type Box } from './edge-labels';

const box = (x: number, y: number): Box => ({ x, y, width: 210, height: 90 });
const A = box(0, 0);
const B = box(400, 0);
const C = box(400, 150);

/** Retângulo do rótulo colocado, para conferir sobreposição. */
function labelBox(text: string, at: { x: number; y: number }): Box {
  const { width, height } = labelSize(text);
  return { x: at.x - width / 2, y: at.y - height / 2, width, height };
}

const intersects = (a: Box, b: Box) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

describe('placeEdgeLabels', () => {
  it('rótulo sozinho e com espaço fica no meio da curva', () => {
    const placed = placeEdgeLabels(
      [{ uid: 't1', source: A, target: B, text: 'Vistoriar' }],
      [A, B],
    );
    expect(placed.get('t1')).toEqual({ ...curveMiddle(A, B), moved: false });
  });

  it('duas setas entre as mesmas caixas não põem um rótulo em cima do outro', () => {
    const inputs = [
      { uid: 't1', source: A, target: B, text: 'Aprovar' },
      { uid: 't2', source: A, target: B, text: 'Pedir ajuste' },
      { uid: 't3', source: A, target: B, text: 'Recusar' },
    ];
    const placed = placeEdgeLabels(inputs, [A, B]);
    const boxes = inputs.map((i) => labelBox(i.text, placed.get(i.uid)!));
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        expect(intersects(boxes[i]!, boxes[j]!)).toBe(false);
      }
    }
    expect([...placed.values()].filter((p) => p.moved)).toHaveLength(2);
  });

  it('o rótulo não cobre caixa nenhuma, nem a de origem nem as do caminho', () => {
    // Caixas vizinhas, com pouca folga: o meio da curva cairia sobre a borda delas.
    const near = box(260, 0);
    const text = 'Contestar atendimento';
    const placed = placeEdgeLabels([{ uid: 't', source: A, target: near, text }], [A, near, C]);
    const label = labelBox(text, placed.get('t')!);
    for (const node of [A, near, C]) expect(intersects(label, node)).toBe(false);
  });

  it('é determinístico: a mesma entrada dá a mesma saída, em qualquer ordem', () => {
    const inputs = [
      { uid: 'b', source: A, target: B, text: 'Recusar' },
      { uid: 'a', source: A, target: B, text: 'Recusar' },
    ];
    const one = placeEdgeLabels(inputs, [A, B]);
    const two = placeEdgeLabels(inputs.toReversed(), [A, B]);
    const byUid = (map: Map<string, unknown>) =>
      [...map.entries()].toSorted(([a], [b]) => a.localeCompare(b));
    expect(byUid(one)).toEqual(byUid(two));
  });
});
