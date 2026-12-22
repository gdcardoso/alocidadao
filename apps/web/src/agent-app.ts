import type { AgentAppResponse } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from './api';
import { useToast } from './ui/Toast';

/**
 * Onde o agente baixa o app Android: o mesmo link do convite por e-mail, configurado em cada
 * ambiente na API (`GET /public/agent-app`). Sem link configurado, `androidUrl` é `null`.
 */
export function useAgentApp(): AgentAppResponse | undefined {
  const query = useQuery({
    queryKey: ['public', 'agent-app'],
    queryFn: () => api.publicAgentApp(),
    // Muda só com a configuração do ambiente.
    staleTime: Infinity,
  });
  return query.data;
}

/** Copia o link do app e avisa na tela; devolve `false` quando o navegador recusa. */
export function useCopyAgentAppLink(): (url: string) => Promise<boolean> {
  const toast = useToast();
  return async (url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      toast.show('Link do app copiado. Mande para o agente, pelo WhatsApp por exemplo.');
      return true;
    } catch {
      return false;
    }
  };
}
