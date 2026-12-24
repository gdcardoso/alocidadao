import { render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { KeepInView } from './keep-in-view';

const setCenter = vi.fn(async () => true);
// Desenho sem deslocamento e com zoom 1: o plano do desenho coincide com a tela da área.
vi.mock('@xyflow/react', () => ({
  useReactFlow: () => ({ getViewport: () => ({ x: 0, y: 0, zoom: 1 }), setCenter }),
}));

type Rect = { left: number; top: number; width: number; height: number };
const rects = new Map<Element, Rect>();
const original = Element.prototype.getBoundingClientRect;

function place(element: Element, rect: Rect) {
  rects.set(element, rect);
}

/** Área de 800×400 com o React Flow, a camada do viewport, uma caixa e um rótulo. */
function mountArea() {
  const area = document.createElement('div');
  Object.defineProperty(area, 'clientWidth', { value: 800 });
  Object.defineProperty(area, 'clientHeight', { value: 400 });
  area.innerHTML = `
    <div class="react-flow"><div class="react-flow__viewport">
      <div class="react-flow__node"><button data-uid="perto">Perto</button></div>
      <div class="react-flow__node"><button data-uid="longe">Longe</button></div>
      <div class="react-flow__viewport-portal"><button data-uid="rotulo">Rótulo</button></div>
    </div></div>`;
  document.body.append(area);
  const get = (uid: string) => area.querySelector(`[data-uid="${uid}"]`)!;
  place(area.querySelector('.react-flow__viewport')!, { left: 0, top: 0, width: 0, height: 0 });
  place(get('perto'), { left: 10, top: 10, width: 200, height: 80 });
  place(get('longe'), { left: 1000, top: 100, width: 200, height: 80 });
  place(get('rotulo'), { left: 900, top: 300, width: 100, height: 26 });
  const ref = createRef<HTMLElement>() as { current: HTMLElement | null };
  ref.current = area;
  return { area, ref, get };
}

beforeEach(() => {
  setCenter.mockClear();
  Element.prototype.getBoundingClientRect = function (this: Element) {
    const r = rects.get(this) ?? { left: 0, top: 0, width: 0, height: 0 };
    const box = { ...r, x: r.left, y: r.top, right: r.left + r.width, bottom: r.top + r.height };
    return { ...box, toJSON: () => box } as DOMRect;
  };
  vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
    callback(0);
    return 0;
  });
});

afterEach(() => {
  Element.prototype.getBoundingClientRect = original;
  rects.clear();
  document.body.innerHTML = '';
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('KeepInView', () => {
  it('centraliza a etapa aberta que está fora da área, sem mudar o zoom', () => {
    const { ref } = mountArea();
    render(<KeepInView areaRef={ref} selectedUid="longe" />);

    expect(setCenter).toHaveBeenCalledWith(1100, 140, expect.objectContaining({ zoom: 1 }));
  });

  it('BUG-07: centraliza também a transição aberta (o rótulo da seta)', () => {
    const { ref } = mountArea();
    render(<KeepInView areaRef={ref} selectedUid="rotulo" />);

    expect(setCenter).toHaveBeenCalledWith(950, 313, expect.anything());
  });

  it('o item já à vista não move o desenho', () => {
    const { ref } = mountArea();
    render(<KeepInView areaRef={ref} selectedUid="perto" />);

    expect(setCenter).not.toHaveBeenCalled();
  });

  it('o foco num botão fora da área traz ele para a vista', () => {
    const { ref, get } = mountArea();
    render(<KeepInView areaRef={ref} selectedUid={null} />);

    (get('longe') as HTMLElement).focus();

    expect(setCenter).toHaveBeenCalledWith(1100, 140, expect.anything());
  });

  it('com "reduzir movimento", o deslocamento é instantâneo', () => {
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: true, media: query }));
    const { ref } = mountArea();
    render(<KeepInView areaRef={ref} selectedUid="longe" />);

    expect(setCenter).toHaveBeenCalledWith(1100, 140, { zoom: 1, duration: 0 });
  });
});
