import { act, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useScrollEdges } from './use-scroll-edges';

function Strip() {
  const ref = useRef<HTMLElement>(null);
  const edges = useScrollEdges(ref);
  return (
    <nav ref={ref} data-testid="strip">
      {`${edges.left ? 'L' : '-'}${edges.right ? 'R' : '-'}`}
    </nav>
  );
}

function size(scrollWidth: number, clientWidth: number) {
  vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(scrollWidth);
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(clientWidth);
}

afterEach(() => vi.restoreAllMocks());

describe('useScrollEdges', () => {
  it('com tudo à vista, nenhum lado tem mais', () => {
    size(300, 300);
    render(<Strip />);
    expect(screen.getByTestId('strip')).toHaveTextContent('--');
  });

  it('no começo, só a direita; no fim, só a esquerda; no meio, os dois', () => {
    size(600, 300);
    render(<Strip />);
    const strip = screen.getByTestId('strip');
    expect(strip).toHaveTextContent('-R');
    act(() => {
      strip.scrollLeft = 300;
      strip.dispatchEvent(new Event('scroll'));
    });
    expect(strip).toHaveTextContent('L-');
    act(() => {
      strip.scrollLeft = 150;
      strip.dispatchEvent(new Event('scroll'));
    });
    expect(strip).toHaveTextContent('LR');
  });
});
