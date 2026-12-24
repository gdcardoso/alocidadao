import { useQueryClient, type QueryKey } from '@tanstack/react-query';
import { useState } from 'react';
import { errorCode } from '../occurrence/use-occurrence-actions';
import { actionFailedMessage } from './action-errors';
import { panelCountsKey } from '../shell/use-panel';
import { useToast } from '../ui/Toast';

export const WORK_ORDER_CHANGED_MESSAGE = 'Esta atividade mudou. Atualizamos o painel.';

const CHANGED_CODES = [
  'work_order_unavailable',
  'work_order_not_found',
  'occurrence_unavailable',
  'occurrence_not_found',
];

/**
 * Decisões do gestor sobre uma atividade da fila (W3 e W4): controla o "pendente", mostra o aviso
 * e, dando certo ou não (atividade que mudou), recarrega a fila e os contadores para o layout
 * abrir o próximo item. Devolve `true` quando a fila foi recarregada (deu certo ou mudou).
 *
 * O detalhe não é apagado do cache aqui: ele continua aberto até a fila voltar, e qualquer
 * renderização nesse meio-tempo (os contadores mudam o contexto do painel) o buscaria de novo,
 * já fora da fila (404). Quem mostra o detalhe usa `gcTime: 0`, e ele some ao fechar.
 */
export function useWorkOrderDecision(options: { tenantId: string; queueKey: QueryKey }) {
  const { tenantId, queueKey } = options;
  const queryClient = useQueryClient();
  const toast = useToast();
  const [pending, setPending] = useState(false);

  /** `notDone`: o que não aconteceu se falhar (ex.: "Nada foi publicado."). */
  async function decide(
    action: () => Promise<unknown>,
    success: string,
    notDone: string,
  ): Promise<boolean> {
    setPending(true);
    try {
      await action();
      toast.show(success);
    } catch (error) {
      const code = errorCode(error);
      if (code === 'not_a_member') return false;
      if (code && CHANGED_CODES.includes(code)) {
        toast.show(WORK_ORDER_CHANGED_MESSAGE);
      } else {
        toast.show(actionFailedMessage(notDone, error));
        return false;
      }
    } finally {
      setPending(false);
    }
    void queryClient.invalidateQueries({ queryKey: queueKey });
    void queryClient.invalidateQueries({ queryKey: panelCountsKey(tenantId) });
    void queryClient.invalidateQueries({ queryKey: ['occurrences'] });
    void queryClient.invalidateQueries({ queryKey: ['triage'] });
    void queryClient.invalidateQueries({ queryKey: ['utility-pending'] });
    return true;
  }

  return { pending, decide };
}
