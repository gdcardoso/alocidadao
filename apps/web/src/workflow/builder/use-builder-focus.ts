import { useCallback, useEffect, useRef, useState } from 'react';

/** De onde o item foi aberto: é para lá que o foco volta ao fechar. */
export type Origin = 'diagram' | 'index' | 'exit' | 'other';

export type FocusRequest =
  | { to: 'panel' }
  | { to: 'panel-field' }
  | { to: 'item'; uid: string; origin: Origin }
  /** Quem abriu de fora do montador (ex.: um problema do aviso geral). */
  | { to: 'element'; element: HTMLElement; fallback: FocusRequest }
  | { to: 'add' };

const FIELD_SELECTOR =
  'input:not([type="hidden"]):not(:disabled), select:not(:disabled), textarea:not(:disabled)';

/**
 * Foco do montador. O pedido fica em estado e é atendido no efeito do render que ele causou,
 * quando o item novo ou o painel já estão no DOM. Os itens são achados por `data-uid` e
 * `data-index-uid`: o React Flow recria os nós, e uma referência ao elemento se perderia.
 */
export function useBuilderFocus() {
  const rootRef = useRef<HTMLDivElement>(null);
  const [request, setRequest] = useState<{ value: FocusRequest } | null>(null);

  useEffect(() => {
    if (request && rootRef.current) focusTarget(rootRef.current, request.value);
  }, [request]);

  // Um objeto novo a cada pedido: o mesmo pedido duas vezes seguidas também é atendido.
  const requestFocus = useCallback((value: FocusRequest) => setRequest({ value }), []);
  return { rootRef, requestFocus };
}

function focusTarget(root: HTMLElement, request: FocusRequest): void {
  const panelTitle = root.querySelector<HTMLElement>('[data-panel-title]');
  const addButton = root.querySelector<HTMLElement>('[data-add-step]');
  switch (request.to) {
    case 'panel':
      panelTitle?.focus();
      return;
    case 'panel-field': {
      const panel = panelTitle?.closest('section');
      const field = panel?.querySelector<HTMLElement>(FIELD_SELECTOR);
      (field ?? panelTitle)?.focus();
      // O texto padrão ("Etapa 9", "Encaminhar 17") vem selecionado: digitar já o substitui.
      if (field instanceof HTMLInputElement && field.type === 'text') field.select();
      return;
    }
    case 'add':
      (addButton ?? root.querySelector<HTMLElement>('[data-index-uid]'))?.focus();
      return;
    case 'element':
      if (request.element.isConnected) request.element.focus();
      else focusTarget(root, request.fallback);
      return;
    case 'item': {
      // Busca pelo atributo, sem montar seletor com o `uid` (não depende de escapar o texto).
      const find = (selector: string, attribute: string) =>
        [...root.querySelectorAll<HTMLElement>(selector)].find(
          (element) => element.getAttribute(attribute) === request.uid,
        );
      const inDiagram = () => find('.react-flow [data-uid]', 'data-uid');
      const inIndex = () => find('[data-index-uid]', 'data-index-uid');
      const element =
        request.origin === 'index' ? (inIndex() ?? inDiagram()) : (inDiagram() ?? inIndex());
      // Dentro do desenho, sem a rolagem do navegador (ela deslocaria o React Flow por dentro):
      // o `KeepInView` traz a caixa para a vista quando ela recebe o foco.
      const inFlow = element?.closest('.react-flow') != null;
      (element ?? addButton)?.focus({ preventScroll: inFlow });
    }
  }
}
