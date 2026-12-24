import { useReactFlow } from '@xyflow/react';
import { useEffect, type RefObject } from 'react';
import { revealPoint } from './reveal-point';

function prefersReducedMotion() {
  return globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
}

/**
 * Mantém à vista o que importa no desenho, sem mudar o zoom: o item aberto (a etapa nova nasce
 * numa coluna à direita, fora do enquadramento inicial; a transição pode vir do índice) e
 * qualquer botão do desenho que receba o foco (Tab até uma caixa fora da tela). Fica dentro do `ReactFlow`, que dá o `setCenter`.
 */
export function KeepInView({
  areaRef,
  selectedUid,
}: {
  areaRef: RefObject<HTMLElement | null>;
  selectedUid: string | null;
}) {
  const { getViewport, setCenter } = useReactFlow();

  useEffect(() => {
    const area = areaRef.current;
    if (!area) return;
    // Mede no plano do desenho, não na tela: ao focar um botão fora da área, o navegador rola o
    // contêiner do React Flow por um instante, e a medida pela tela diria que ele está à vista.
    const reveal = (element: Element) => {
      const layer = area.querySelector('.react-flow__viewport');
      if (!layer) return;
      const { x: tx, y: ty, zoom } = getViewport();
      const item = element.getBoundingClientRect();
      const origin = layer.getBoundingClientRect();
      const box = {
        left: (item.left - origin.left) / zoom,
        top: (item.top - origin.top) / zoom,
        right: (item.right - origin.left) / zoom,
        bottom: (item.bottom - origin.top) / zoom,
      };
      const visible = {
        left: -tx / zoom,
        top: -ty / zoom,
        right: (area.clientWidth - tx) / zoom,
        bottom: (area.clientHeight - ty) / zoom,
      };
      const center = revealPoint(box, visible);
      if (!center) return;
      void setCenter(center.x, center.y, {
        zoom,
        duration: prefersReducedMotion() ? 0 : 200,
      });
    };
    const onFocus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.closest('[data-uid]')) {
        reveal(event.target);
      }
    };
    area.addEventListener('focusin', onFocus);

    // O item aberto (etapa ou transição): depois da pintura, quando o item novo já tem lugar.
    let frame = 0;
    if (selectedUid) {
      frame = requestAnimationFrame(() => {
        // Caixa ou rótulo de seta: os dois levam o `uid` do item, que não se repete entre eles.
        const element = [...area.querySelectorAll('.react-flow [data-uid]')].find(
          (candidate) => candidate.getAttribute('data-uid') === selectedUid,
        );
        if (element) reveal(element);
      });
    }
    return () => {
      area.removeEventListener('focusin', onFocus);
      cancelAnimationFrame(frame);
    };
  }, [areaRef, selectedUid, getViewport, setCenter]);

  return null;
}
