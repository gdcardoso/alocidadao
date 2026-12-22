import { createContext, useContext } from 'react';

/**
 * Pedido de fechar do diálogo em volta: passa pela pergunta de descarte quando há texto. `then`
 * roda depois de fechar (ex.: ir para outra página por um link dentro do diálogo).
 */
export const DialogRequestClose = createContext<((then?: () => void) => void) | null>(null);

/**
 * Sair do diálogo por um link: dentro de um diálogo, passa pela pergunta de descarte e só então
 * segue; fora de diálogo, `null` (o link navega como sempre).
 */
export function useDialogLeave(): ((then: () => void) => void) | null {
  return useContext(DialogRequestClose);
}
