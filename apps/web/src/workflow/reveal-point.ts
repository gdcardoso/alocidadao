type Box = Pick<DOMRect, 'left' | 'top' | 'right' | 'bottom'>;

/**
 * Ponto a centralizar para mostrar o elemento, ou `null` se ele já está inteiro dentro da área
 * visível. Vale em qualquer plano, desde que os dois retângulos estejam no mesmo.
 */
export function revealPoint(element: Box, area: Box): { x: number; y: number } | null {
  const inside =
    element.left >= area.left &&
    element.top >= area.top &&
    element.right <= area.right &&
    element.bottom <= area.bottom;
  if (inside) return null;
  return { x: (element.left + element.right) / 2, y: (element.top + element.bottom) / 2 };
}
