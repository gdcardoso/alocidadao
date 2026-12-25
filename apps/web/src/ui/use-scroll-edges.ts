import { type RefObject, useEffect, useState } from 'react';

export interface ScrollEdges {
  /** Há conteúdo escondido à esquerda (a faixa foi rolada). */
  left: boolean;
  /** Há conteúdo escondido à direita. */
  right: boolean;
}

/** Folga para arredondamentos: 1 px de sobra não conta como "tem mais". */
const SLACK = 1;

/**
 * De que lado uma faixa que rola de lado esconde conteúdo, para o esmaecido aparecer só onde há
 * mais para ver. Acompanha a rolagem e as mudanças de largura (os números das abas chegam depois).
 */
export function useScrollEdges(ref: RefObject<HTMLElement | null>): ScrollEdges {
  const [edges, setEdges] = useState<ScrollEdges>({ left: false, right: false });
  useEffect(() => {
    const strip = ref.current;
    if (!strip) return;
    const measure = () => {
      const max = strip.scrollWidth - strip.clientWidth;
      const left = strip.scrollLeft > SLACK;
      const right = strip.scrollLeft < max - SLACK;
      setEdges((current) =>
        current.left === left && current.right === right ? current : { left, right },
      );
    };
    measure();
    strip.addEventListener('scroll', measure, { passive: true });
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(measure);
    observer?.observe(strip);
    for (const child of Array.from(strip.children)) observer?.observe(child);
    return () => {
      strip.removeEventListener('scroll', measure);
      observer?.disconnect();
    };
  }, [ref]);
  return edges;
}
