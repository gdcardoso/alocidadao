import { type RefObject, useEffect, useRef } from 'react';

/** Folga na borda: a faixa esmaece os últimos 28 px no celular. */
const EDGE = 32;
/**
 * Depois de abrir ou trocar de aba, por quanto tempo a faixa ainda acompanha mudanças de largura
 * (os números chegam depois da primeira pintura e alargam as abas). Passado isso, quem rola a
 * faixa é a pessoa: uma contagem nova não a puxa de volta.
 */
const SETTLE_MS = 3000;

/** Rola a faixa para a aba ativa ficar inteira à vista. Só mexe no `scrollLeft` da faixa. */
function bringActiveIntoView(strip: HTMLElement, smooth: boolean) {
  const tab = strip.querySelector<HTMLElement>('[aria-current="page"]');
  if (!tab || strip.scrollWidth <= strip.clientWidth) return;
  const stripBox = strip.getBoundingClientRect();
  const tabBox = tab.getBoundingClientRect();
  let delta = 0;
  if (tabBox.right > stripBox.right - EDGE) delta = tabBox.right - (stripBox.right - EDGE);
  else if (tabBox.left < stripBox.left + EDGE) delta = tabBox.left - (stripBox.left + EDGE);
  const max = strip.scrollWidth - strip.clientWidth;
  const left = Math.min(max, Math.max(0, strip.scrollLeft + delta));
  if (left === strip.scrollLeft) return;
  const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  strip.scrollTo({ left, behavior: smooth && !reduce ? 'smooth' : 'auto' });
}

/**
 * Faixa de abas que rola de lado (celular): mantém a aba ativa (`aria-current="page"`) inteira à
 * vista ao abrir e quando ela muda. Logo depois, enquanto os números das abas chegam e as
 * alargam, mede de novo (sem isso, a aba aberta direto ficava cortada na borda).
 */
export function useActiveTabInView(stripRef: RefObject<HTMLElement | null>, activeKey: string) {
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    const strip = stripRef.current;
    if (!strip) return;
    // Rola na abertura e a cada troca de aba; entre uma e outra, quem rola a faixa é a pessoa.
    if (lastKey.current !== activeKey) {
      const first = lastKey.current === null;
      lastKey.current = activeKey;
      bringActiveIntoView(strip, !first);
    }
    // O acompanhamento das larguras fica fora da guarda: no modo estrito o efeito roda duas
    // vezes, e a segunda precisa recriar o observador que a limpeza desligou.
    if (typeof ResizeObserver === 'undefined') return;
    const until = performance.now() + SETTLE_MS;
    const observer = new ResizeObserver(() => {
      if (performance.now() > until) observer.disconnect();
      else bringActiveIntoView(strip, false);
    });
    for (const child of Array.from(strip.children)) observer.observe(child);
    const timer = setTimeout(() => observer.disconnect(), SETTLE_MS);
    return () => {
      clearTimeout(timer);
      observer.disconnect();
    };
  }, [stripRef, activeKey]);
}
