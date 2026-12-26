import { useEffect } from 'react';

/** Nome do produto no fim do título da aba do navegador. */
export const DOCUMENT_TITLE_SUFFIX = 'Alô Cidadão';

/**
 * Título da aba do navegador por tela ("Em atendimento — Alô Cidadão"): com várias abas abertas e
 * no leitor de tela, o título fixo não dizia onde a pessoa estava.
 */
export function useDocumentTitle(title: string | null) {
  useEffect(() => {
    if (!title) return;
    document.title = `${title} — ${DOCUMENT_TITLE_SUFFIX}`;
  }, [title]);
}

/**
 * Com a gaveta aberta, a ocorrência vai na frente do título da tela ("Buraco na via, Rua 10 ·
 * Em atendimento — Alô Cidadão"); ao fechar, volta o da tela.
 */
export function useDocumentTitlePrefix(prefix: string | null) {
  useEffect(() => {
    if (!prefix) return;
    const previous = document.title;
    document.title = `${prefix} · ${previous}`;
    return () => {
      document.title = previous;
    };
  }, [prefix]);
}
