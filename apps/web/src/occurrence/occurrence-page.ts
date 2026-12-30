import { useEffect } from 'react';
import { useLocation, useNavigate } from 'react-router';

/** Endereço da tela cheia da ocorrência: o protocolo de um relato dela (#47). */
export function occurrencePath(protocol: string): string {
  return `/relatos/${encodeURIComponent(protocol)}`;
}

/** O que a lista manda para a tela cheia: a ocorrência já conhecida e o endereço da lista. */
export interface OccurrencePageState {
  occurrenceId?: string;
  /** A lista com os filtros (sem `?ocorrencia=`): o Voltar volta para ela. */
  from?: string;
}

/** Linha que recebe o foco ao voltar da tela cheia (sobrevive à troca de tela). */
const RETURN_KEY = 'alocidadao:occurrence-return';

export function rememberReturnRow(occurrenceId: string) {
  try {
    sessionStorage.setItem(RETURN_KEY, occurrenceId);
  } catch {
    // Sem sessionStorage (modo privado antigo): volta à lista sem posicionar a linha.
  }
}

/**
 * Abre a tela cheia da ocorrência a partir de uma lista. A gaveta aberta (`?ocorrencia=`) sai do
 * endereço da lista antes: o Voltar cai na lista como estava, sem a prévia por cima.
 */
export function useOpenOccurrencePage() {
  const navigate = useNavigate();
  const location = useLocation();
  return (occurrenceId: string, protocol: string) => {
    const search = new URLSearchParams(location.search);
    const hadDrawer = search.has('ocorrencia');
    search.delete('ocorrencia');
    const query = search.toString();
    const from = `${location.pathname}${query ? `?${query}` : ''}`;
    if (hadDrawer) void navigate(from, { replace: true });
    const state: OccurrencePageState = { occurrenceId, from };
    void navigate(occurrencePath(protocol), { state });
  };
}

/** Quanto esperar a linha aparecer (a lista volta do cache, mas pode recarregar). */
const RETURN_WAIT_MS = 3000;

/**
 * Na volta da tela cheia, a linha da ocorrência (`[data-row-id]`) volta à vista e recebe o foco:
 * a lista não perde a posição de quem estava descendo por ela.
 */
export function useReturnToRow() {
  const location = useLocation();
  useEffect(() => {
    let id: string | null = null;
    try {
      id = sessionStorage.getItem(RETURN_KEY);
    } catch {
      return;
    }
    if (!id || location.pathname.startsWith('/relatos/')) return;
    const started = performance.now();
    let frame = 0;
    const find = () => {
      const row = document.querySelector<HTMLElement>(`[data-row-id="${CSS.escape(id!)}"]`);
      if (row) {
        sessionStorage.removeItem(RETURN_KEY);
        row.scrollIntoView?.({ block: 'center' });
        const target = row.tabIndex >= 0 ? row : row.querySelector<HTMLElement>('button');
        target?.focus({ preventScroll: true });
        return;
      }
      if (performance.now() - started > RETURN_WAIT_MS) {
        sessionStorage.removeItem(RETURN_KEY);
        return;
      }
      frame = requestAnimationFrame(find);
    };
    frame = requestAnimationFrame(find);
    return () => cancelAnimationFrame(frame);
  }, [location.pathname]);
}
