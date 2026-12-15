import { useEffect, useRef } from 'react';

/** O atalho não vale enquanto alguém digita ou há um diálogo aberto. */
function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/**
 * `J` abre o próximo item da fila e `K` o anterior, sem tirar a mão do teclado. Sem item
 * aberto, `J` abre o primeiro. A linha aberta (`[data-selected="true"]`) rola até ficar à vista.
 */
export function useRowShortcuts(
  ids: readonly string[],
  selectedId: string | null,
  select: (id: string) => void,
) {
  const latest = useRef({ ids, selectedId, select });
  useEffect(() => {
    latest.current = { ids, selectedId, select };
  });

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if (event.metaKey || event.ctrlKey || event.altKey || event.shiftKey) return;
      if (event.key !== 'j' && event.key !== 'k') return;
      if (isTyping(event.target) || document.querySelector('[role="dialog"]')) return;
      const { ids: list, selectedId: current, select: open } = latest.current;
      if (list.length === 0) return;
      const index = current ? list.indexOf(current) : -1;
      const next =
        event.key === 'j'
          ? Math.min(index + 1, list.length - 1)
          : index === -1
            ? 0
            : Math.max(index - 1, 0);
      const id = list[next];
      if (id === undefined || id === current) return;
      event.preventDefault();
      open(id);
    }
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    if (!selectedId) return;
    document
      .querySelector('tr[data-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
  }, [selectedId]);
}
