import { useEffect, useRef } from 'react';

/** Caixas e opções não recebem texto: com o foco numa delas (depois de marcar), J/K valem. */
const NON_TEXT_INPUTS = new Set(['checkbox', 'radio', 'button', 'submit', 'reset']);

/** O atalho não vale enquanto alguém digita ou há um diálogo aberto. */
export function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return (
    target.isContentEditable ||
    (target instanceof HTMLInputElement && !NON_TEXT_INPUTS.has(target.type)) ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** O botão principal do rodapé da gaveta aberta, se houver e estiver habilitado. */
export function drawerPrimaryAction(): HTMLButtonElement | null {
  return document.querySelector<HTMLButtonElement>(
    'aside[aria-label="Painel da ocorrência"] footer button[data-variant="primary"]:not(:disabled)',
  );
}

/**
 * `J` abre o próximo item da fila e `K` o anterior, sem tirar a mão do teclado. Sem item
 * aberto, `J` abre o primeiro. `A` aciona a ação principal da gaveta aberta (Atribuir, Revisar…),
 * que abre o diálogo dela: nada é aplicado sem confirmar (A340). A linha aberta
 * (`[data-selected="true"]`) rola até ficar à vista.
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
      if (event.key !== 'j' && event.key !== 'k' && event.key !== 'a') return;
      if (isTyping(event.target) || document.querySelector('[role="dialog"]')) return;
      const { ids: list, selectedId: current, select: open } = latest.current;
      if (event.key === 'a') {
        const action = current ? drawerPrimaryAction() : null;
        if (!action) return;
        event.preventDefault();
        action.click();
        return;
      }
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
      .querySelector('[data-selected="true"]')
      ?.scrollIntoView?.({ block: 'nearest', behavior: 'auto' });
  }, [selectedId]);
}
