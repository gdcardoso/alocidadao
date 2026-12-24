import type { OutboxItem } from './outbox';

// Avisos de espaço no celular e de envios parados (#22), puros.

/** Abaixo disso, avisa antes da câmera: fotos novas podem não caber. */
export const LOW_STORAGE_BYTES = 200 * 1024 * 1024;
/** Envio esperando há mais que isso conta como parado. */
export const STALLED_AFTER_MS = 24 * 60 * 60 * 1000;
/** Mais envios esperando que isso também conta como parado. */
export const STALLED_COUNT = 10;

export const LOW_STORAGE_TEXT =
  'Pouco espaço no celular. Libere espaço para as fotos não se perderem.';
export const STALLED_TEXT =
  'Há envios esperando sinal há muito tempo. Procure um lugar com internet.';

/** Aviso de espaço baixo; `null` com espaço ou quando não deu para medir. */
export function lowStorageWarning(availableBytes: number | null): string | null {
  if (availableBytes === null || !Number.isFinite(availableBytes) || availableBytes < 0) {
    return null;
  }
  return availableBytes < LOW_STORAGE_BYTES ? LOW_STORAGE_TEXT : null;
}

/** Aviso de envios parados: algum esperando há mais de 24 h, ou mais de 10 esperando. */
export function stalledSendsWarning(queue: readonly OutboxItem[], now: number): string | null {
  const waiting = queue.filter((item) => item.status === 'pending' || item.status === 'sending');
  if (waiting.length > STALLED_COUNT) return STALLED_TEXT;
  return waiting.some((item) => now - item.createdAt > STALLED_AFTER_MS) ? STALLED_TEXT : null;
}
