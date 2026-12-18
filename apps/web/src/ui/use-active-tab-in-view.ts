import { type RefObject, useEffect, useRef } from 'react';

/** Folga na borda: a faixa esmaece os últimos 28 px no celular. */
const EDGE = 32;

/**
 * Faixa de abas que rola de lado (celular): mantém a aba ativa (`aria-current="page"`) inteira à
 * vista ao abrir e quando ela muda. Só mexe no `scrollLeft` da faixa, nunca na rolagem da página.
 */
export function useActiveTabInView(stripRef: RefObject<HTMLElement | null>, activeKey: string) {
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    // Roda na abertura e a cada troca de aba; entre uma e outra, quem rola a faixa é a pessoa.
    if (lastKey.current === activeKey) return;
    const first = lastKey.current === null;
    lastKey.current = activeKey;
    const strip = stripRef.current;
    const tab = strip?.querySelector<HTMLElement>('[aria-current="page"]');
    if (!strip || !tab || strip.scrollWidth <= strip.clientWidth) return;
    const stripBox = strip.getBoundingClientRect();
    const tabBox = tab.getBoundingClientRect();
    let delta = 0;
    if (tabBox.right > stripBox.right - EDGE) delta = tabBox.right - (stripBox.right - EDGE);
    else if (tabBox.left < stripBox.left + EDGE) delta = tabBox.left - (stripBox.left + EDGE);
    const max = strip.scrollWidth - strip.clientWidth;
    const left = Math.min(max, Math.max(0, strip.scrollLeft + delta));
    if (left === strip.scrollLeft) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    strip.scrollTo({
      left,
      behavior: first || reduce ? 'auto' : 'smooth',
    });
  }, [stripRef, activeKey]);
}
