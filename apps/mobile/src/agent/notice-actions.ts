import { removeOutboxItem, retryOutboxItem } from '../offline/outbox-service';
import type { AgentNoticeAction, AgentQueueNotice } from './agent-view';

/**
 * Botão do aviso de envio não aplicado. "Tentar de novo" põe o item de volta na fila; "Remover
 * envio" e "Ok, entendi" tiram o item e as fotos dele, e os envios que o aviso resume.
 */
export function runNoticeAction(
  action: AgentNoticeAction,
  notice: Pick<AgentQueueNotice, 'itemId' | 'alsoClears'>,
): void {
  const run =
    action.kind === 'retry'
      ? retryOutboxItem(notice.itemId)
      : Promise.all([notice.itemId, ...notice.alsoClears].map((id) => removeOutboxItem(id)));
  run.catch((error: unknown) => console.warn('Falha no aviso de envio', action.kind, error));
}
