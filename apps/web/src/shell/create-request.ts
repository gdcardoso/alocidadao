import { useEffect, useRef } from 'react';
import { useSearchParams } from 'react-router';

/**
 * Parâmetro que pede ao painel para abrir o diálogo de cadastro da página (o atalho
 * "Cadastrar equipe" / "Cadastrar gestor" do backoffice usa `?cadastrar=1`).
 */
export const CREATE_PARAM = 'cadastrar';

/** Caminho do painel com o pedido de cadastro (mantém a busca que o caminho já tiver). */
export function withCreateRequest(path: string): string {
  const [pathname = '', search = ''] = path.split('?');
  const params = new URLSearchParams(search);
  params.set(CREATE_PARAM, '1');
  return `${pathname}?${params.toString()}`;
}

/**
 * Atende o pedido de cadastro sempre que ele aparece na URL, ao entrar na página ou depois: chama
 * `open` e tira o parâmetro (sem nova entrada no histórico), para recarregar ou voltar não reabrir.
 */
export function useCreateRequest(open: () => void): void {
  const [params, setParams] = useSearchParams();
  const requested = params.get(CREATE_PARAM) === '1';
  const openRef = useRef(open);

  useEffect(() => {
    openRef.current = open;
  });

  useEffect(() => {
    if (!requested) return;
    openRef.current();
    setParams(
      (previous) => {
        const search = new URLSearchParams(previous);
        search.delete(CREATE_PARAM);
        return search;
      },
      { replace: true },
    );
  }, [requested, setParams]);
}
