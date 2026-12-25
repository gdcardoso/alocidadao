import { render } from '@testing-library/react';
import { useRef } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useActiveTabInView } from './use-active-tab-in-view';

function Strip({ active }: { active: string }) {
  const ref = useRef<HTMLElement>(null);
  useActiveTabInView(ref, active);
  return (
    <nav ref={ref} data-testid="strip">
      {['a', 'b', 'c'].map((key) => (
        <a key={key} href={`#${key}`} aria-current={key === active ? 'page' : undefined}>
          {key}
        </a>
      ))}
    </nav>
  );
}

function rect(left: number, right: number) {
  return { left, right, top: 0, bottom: 44, width: right - left, height: 44 } as DOMRect;
}

/** Faixa de 0 a 300 com 600 de conteúdo; a aba "c" vai de 420 a 520. */
function layout() {
  const scrollTo = vi.fn();
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(600);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(300);
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
    this: HTMLElement,
  ) {
    if (this.tagName === 'NAV') return rect(0, 300);
    if (this.textContent === 'c') return rect(420, 520);
    return rect(0, 80);
  });
  HTMLElement.prototype.scrollTo = scrollTo as unknown as typeof HTMLElement.prototype.scrollTo;
  return scrollTo;
}

describe('useActiveTabInView', () => {
  it('rola a faixa até a aba ativa cortada, sem animar ao abrir', () => {
    const scrollTo = layout();
    render(<Strip active="c" />);
    // 520 - (300 - 32): a aba termina antes do esmaecido da borda.
    expect(scrollTo).toHaveBeenCalledWith({ left: 252, behavior: 'auto' });
    vi.restoreAllMocks();
  });

  it('não rola quando a aba ativa já está à vista', () => {
    const scrollTo = layout();
    render(<Strip active="a" />);
    expect(scrollTo).not.toHaveBeenCalled();
    vi.restoreAllMocks();
  });

  it('mede de novo quando as abas alargam logo depois de abrir (os números chegam)', () => {
    let notify = () => {};
    vi.stubGlobal(
      'ResizeObserver',
      class {
        constructor(callback: () => void) {
          notify = callback;
        }
        observe() {}
        disconnect() {}
      },
    );
    const scrollTo = layout();
    let cRight = 260;
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (
      this: HTMLElement,
    ) {
      if (this.tagName === 'NAV') return rect(0, 300);
      if (this.textContent === 'c') return rect(cRight - 100, cRight);
      return rect(0, 80);
    });
    render(<Strip active="c" />);
    // Na primeira medida a aba cabia.
    expect(scrollTo).not.toHaveBeenCalled();
    // Os números chegam e empurram a aba para baixo do esmaecido.
    cRight = 520;
    notify();
    expect(scrollTo).toHaveBeenCalledWith({ left: 252, behavior: 'auto' });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });
});
