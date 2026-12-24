/**
 * O React Flow mede os nós e as alças pelo layout do navegador, que o jsdom não tem: sem isto,
 * os nós ficam ocultos e as setas não são desenhadas. Segue o guia de testes do React Flow, e
 * devolve tudo ao estado original no fim do arquivo de teste.
 */
import { afterAll, beforeAll } from 'vitest';

class ResizeObserverStub {
  private readonly callback: ResizeObserverCallback;
  private readonly timers = new Set<ReturnType<typeof setTimeout>>();

  constructor(callback: ResizeObserverCallback) {
    this.callback = callback;
  }

  observe(target: Element) {
    // Como no navegador, o aviso chega depois da montagem.
    const timer = setTimeout(() => {
      this.timers.delete(timer);
      this.callback([{ target } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }, 0);
    this.timers.add(timer);
  }

  unobserve() {}

  disconnect() {
    for (const timer of this.timers) clearTimeout(timer);
    this.timers.clear();
  }
}

class DOMMatrixReadOnlyStub {
  m22: number;

  constructor(transform?: string) {
    const scale = transform?.match(/scale\(([0-9.]+)\)/)?.[1];
    this.m22 = scale === undefined ? 1 : Number(scale);
  }
}

const RECT = { x: 0, y: 0, top: 0, left: 0, bottom: 80, right: 220, width: 220, height: 80 };

export function stubReactFlowLayout() {
  const original = {
    ResizeObserver: globalThis.ResizeObserver,
    DOMMatrixReadOnly: globalThis.DOMMatrixReadOnly,
    offsetHeight: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetHeight'),
    offsetWidth: Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'offsetWidth'),
    getBoundingClientRect: Element.prototype.getBoundingClientRect,
    getBBox: Object.getOwnPropertyDescriptor(SVGElement.prototype, 'getBBox'),
  };

  beforeAll(() => {
    globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
    globalThis.DOMMatrixReadOnly = DOMMatrixReadOnlyStub as unknown as typeof DOMMatrixReadOnly;
    Object.defineProperties(HTMLElement.prototype, {
      offsetHeight: { configurable: true, get: () => RECT.height },
      offsetWidth: { configurable: true, get: () => RECT.width },
    });
    Element.prototype.getBoundingClientRect = () => ({ ...RECT, toJSON: () => RECT }) as DOMRect;
    Object.defineProperty(SVGElement.prototype, 'getBBox', {
      configurable: true,
      value: () => ({ x: 0, y: 0, width: 0, height: 0 }) as DOMRect,
    });
  });

  afterAll(() => {
    globalThis.ResizeObserver = original.ResizeObserver;
    globalThis.DOMMatrixReadOnly = original.DOMMatrixReadOnly;
    Element.prototype.getBoundingClientRect = original.getBoundingClientRect;
    for (const [proto, name, descriptor] of [
      [HTMLElement.prototype, 'offsetHeight', original.offsetHeight],
      [HTMLElement.prototype, 'offsetWidth', original.offsetWidth],
      [SVGElement.prototype, 'getBBox', original.getBBox],
    ] as const) {
      if (descriptor) Object.defineProperty(proto, name, descriptor);
      else delete (proto as unknown as Record<string, unknown>)[name];
    }
  });
}
