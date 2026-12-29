import NetInfo from '@react-native-community/netinfo';
import { OUTBOX_OWNER_KEY } from '../auth/login-flow';
import { createSessionTransport } from '../auth/native-session';
import { api } from '../lib/api';
import { measureApiLatency, toConnectionContext } from '../lib/connection';
import { deviceInfo } from '../lib/device-info';
import { readNetSnapshot } from '../lib/net-info';
import { secureStore } from '../lib/secure-store';
import {
  clearBackoff,
  nextSendAt,
  processOutbox,
  processOutboxItem,
  retryItem,
  type CreatedRequest,
  type ItemOutcome,
  type OutboxItem,
  type ProcessOutboxDeps,
} from './outbox';
import {
  besideSyncPass,
  emitOutbox,
  exclusive,
  getOutboxSnapshot,
  subscribeOutbox,
  rememberSentRequests,
  setOutboxItems,
  type SentRequest,
} from './outbox-state';
import { createSingleFlight } from './single-flight';
import {
  enqueueCreateRequestNative,
  enqueueNative,
  openOutboxStore,
  type SqliteOutboxStore,
} from './sqlite-outbox-store';

// A fila do app, uma só para todas as telas: as passadas de envio, o envio imediato da Nova
// solicitação e a remoção rodam uma de cada vez, para nenhum item ser enviado duas vezes.

/** Monta o contexto de conexão de cada envio (rede, latência até a API, upload, offline). */
const connection: ProcessOutboxDeps['connection'] = async (m) => {
  const net = await readNetSnapshot();
  const apiLatencyMs = await measureApiLatency(() => api.health());
  return toConnectionContext(net, {
    apiLatencyMs,
    uploadDurationMs: m.uploadDurationMs,
    sentOffline: m.sentOffline,
  });
};

export { getOutboxSnapshot, subscribeOutbox, type OutboxSnapshot } from './outbox-state';

/** Resultado de uma passada para quem a acompanha. */
export interface OutboxSyncedEvent {
  /** Itens enviados nesta passada (ações e solicitações). */
  sent: number;
}

const syncedListeners = new Set<(event: OutboxSyncedEvent) => void>();

/** Avisa depois de cada passada da fila (as telas atualizam as listas). */
export function onOutboxSynced(listener: (event: OutboxSyncedEvent) => void): () => void {
  syncedListeners.add(listener);
  return () => syncedListeners.delete(listener);
}

/** Solicitação enviada não precisa mais ficar na tabela (as fotos já saíram com o `done`). */
async function pruneSentRequests(store: SqliteOutboxStore): Promise<void> {
  for (const item of await store.list()) {
    if (item.kind === 'create_request' && item.status === 'done') await store.remove(item.id);
  }
}

/** Relê a fila para as telas. */
export async function refreshOutbox(): Promise<void> {
  const store = await openOutboxStore();
  setOutboxItems(await store.list());
}

let retryTimer: ReturnType<typeof setTimeout> | null = null;

/** Menor intervalo entre passadas do timer: uma passada que falha não vira laço. */
const MIN_RETRY_DELAY_MS = 1_000;

/**
 * Tenta de novo quando vencer a espera do primeiro item que a passada pode enviar (só com
 * rede). A passada para nesse item (FIFO), então a espera de um item de trás não adianta:
 * usá-la fazia passadas seguidas, a cada 200 ms, até o primeiro vencer.
 */
async function scheduleRetry(): Promise<void> {
  if (retryTimer) clearTimeout(retryTimer);
  retryTimer = null;
  const store = await openOutboxStore();
  const ownerId = await secureStore.getItem(OUTBOX_OWNER_KEY);
  const next = nextSendAt(await store.list(), ownerId);
  if (next === null || (await NetInfo.fetch()).isConnected !== true) return;
  retryTimer = setTimeout(
    () => void syncOutbox(),
    Math.max(next - Date.now(), 0) + MIN_RETRY_DELAY_MS,
  );
}

/** Guarda as solicitações enviadas (com o id do servidor) antes de elas saírem da fila. */
async function rememberCreated(store: SqliteOutboxStore, created: readonly CreatedRequest[]) {
  if (created.length === 0) return;
  const byId = new Map((await store.list()).map((item) => [item.id, item]));
  const sent: SentRequest[] = [];
  for (const { itemId, requestId } of created) {
    const item = byId.get(itemId);
    if (item) sent.push({ item, requestId });
  }
  rememberSentRequests(sent);
}

async function syncPass(): Promise<void> {
  emitOutbox({ syncing: true });
  let sent = 0;
  try {
    const store = await openOutboxStore();
    // Montado a cada passada: pega a sessão do login atual (a prefeitura vem de cada item).
    const transport = await createSessionTransport();
    const ownerId = await secureStore.getItem(OUTBOX_OWNER_KEY);
    const result = await processOutbox({
      store,
      transport,
      connection,
      device: deviceInfo,
      ownerId,
    });
    sent = result.sent;
    // O cartão da enviada fica na tela 4 até a lista do servidor trazer a solicitação.
    await rememberCreated(store, result.created);
    await pruneSentRequests(store);
    emitOutbox({ lastSyncError: null });
  } catch (error) {
    // Uma passada que falha não pode derrubar o rearme do timer nem virar rejeição solta.
    console.warn('Falha na sincronização da fila', error);
    emitOutbox({ lastSyncError: error instanceof Error ? error.message : String(error) });
  } finally {
    emitOutbox({ syncing: false });
    await refreshOutbox().catch((error: unknown) => console.warn('Falha ao ler a fila', error));
    for (const listener of syncedListeners) listener({ sent });
  }
  await scheduleRetry().catch((error: unknown) => console.warn('Falha ao reagendar a fila', error));
}

/** Uma passada pela fila; chamadas ao mesmo tempo compartilham a mesma passada. */
export const syncOutbox: () => Promise<void> = createSingleFlight(() => exclusive(syncPass));

/**
 * A rede voltou ou o app voltou ao primeiro plano: tira a espera dos pendentes e passa pela
 * fila. O sinal pode durar só um minuto, e a espera chega a 5 min.
 */
export async function syncOutboxNow(): Promise<void> {
  await exclusive(async () => clearBackoff(await openOutboxStore())).catch((error: unknown) =>
    console.warn('Falha ao tirar a espera da fila', error),
  );
  await syncOutbox();
}

/** Quanto a Nova solicitação espera uma passada em andamento antes de só guardar o relato. */
const SUBMIT_WAIT_MS = 3_000;

/** Resolve `true` se a passada em andamento terminar dentro de `ms` (ou se não houver). */
function passEndsWithin(ms: number): Promise<boolean> {
  if (!getOutboxSnapshot().syncing) return Promise.resolve(true);
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      unsubscribe();
      resolve(false);
    }, ms);
    const unsubscribe = subscribeOutbox(() => {
      if (getOutboxSnapshot().syncing) return;
      clearTimeout(timer);
      unsubscribe();
      resolve(true);
    });
  });
}

type EnqueueInput = Parameters<typeof enqueueCreateRequestNative>[1];

/**
 * Guarda a solicitação na fila e, com `sendNow`, envia na hora. Se a rede cair no meio, o item
 * fica na fila (`retry`) e sai sozinho depois: o relato nunca se perde. Recusa na hora não
 * fica na fila: quem chama mostra o motivo com a tela ainda aberta. `online` diz só se o
 * aparelho tinha rede (o item criado sem ela vai marcado como offline).
 */
export async function submitCreateRequest(
  input: EnqueueInput & { sendNow: boolean },
): Promise<{ item: OutboxItem; outcome: ItemOutcome | null }> {
  if (!(await passEndsWithin(SUBMIT_WAIT_MS))) {
    // Passada lenta (sinal fraco, itens antigos): o botão não fica girando por minutos. O relato
    // fica guardado já, e a passada seguinte o envia (ela reagenda ao terminar).
    const { sendNow: _sendNow, ...enqueueInput } = input;
    const item = await besideSyncPass(async () => {
      const store = await openOutboxStore();
      const queued = await enqueueCreateRequestNative(store, enqueueInput);
      await refreshOutbox();
      return queued;
    });
    return { item, outcome: { kind: 'retry', error: 'sync_in_progress' } };
  }
  return exclusive(async () => {
    const store = await openOutboxStore();
    const { sendNow, ...enqueueInput } = input;
    const item = await enqueueCreateRequestNative(store, enqueueInput);
    let outcome: ItemOutcome | null = null;
    if (sendNow) {
      try {
        const transport = await createSessionTransport();
        // Na tela, quem trata `invalid_answers` é ela (recarrega as perguntas), não a fila.
        outcome = await processOutboxItem(
          { store, transport, connection, device: deviceInfo, interactive: true },
          item,
        );
        // Enviada ou recusada na hora: a tela mostra o resultado e o item sai da fila.
        if (outcome.kind !== 'retry') await store.remove(item.id);
      } catch (error) {
        // Erro fora do envio (ex.: banco): o item continua pendente para a próxima passada.
        console.warn('Falha ao enviar a solicitação', error);
        await store.update(item.id, { status: 'pending' }).catch(() => undefined);
        outcome = { kind: 'retry', error: error instanceof Error ? error.message : String(error) };
      }
    }
    await refreshOutbox().catch(() => undefined);
    if (outcome?.kind === 'retry') void scheduleRetry().catch(() => undefined);
    return { item, outcome };
  });
}

/**
 * Tira da fila as ações do agente já enviadas que a lista do servidor já mostra (a lista do
 * agente só usa a ação enviada até a próxima lista da prefeitura chegar).
 */
export function removeSentAgentActions(ids: readonly string[]): Promise<void> {
  return exclusive(async () => {
    const store = await openOutboxStore();
    const wanted = new Set(ids);
    for (const item of await store.list()) {
      if (wanted.has(item.id) && item.kind === 'work_order_action' && item.status === 'done') {
        await store.remove(item.id);
      }
    }
    await refreshOutbox();
  });
}

/** Tira o item da fila (e as fotos guardadas dele). */
export function removeOutboxItem(id: string): Promise<void> {
  return exclusive(async () => {
    const store = await openOutboxStore();
    await store.remove(id);
    await refreshOutbox();
  });
}

/**
 * "Tentar de novo" (#22): a falha recuperável volta para a fila e a fila sai em seguida. Sem
 * rede, o item espera o sinal como os outros.
 */
export async function retryOutboxItem(id: string): Promise<void> {
  // Fora da vez da passada: com sinal fraco ela demora minutos, e o toque ficaria sem resposta.
  // É seguro: o item `failed` não está na lista que a passada em andamento já leu.
  const retried = await besideSyncPass(async () => {
    const store = await openOutboxStore();
    const ok = await retryItem(store, id);
    if (ok) await refreshOutbox();
    return ok;
  });
  if (retried) void syncOutbox();
}

/** Tira da fila os itens que `pick` escolhe na lista atual (e as fotos guardadas deles). */
export function removeOutboxItemsWhere(
  pick: (items: OutboxItem[]) => readonly string[],
): Promise<void> {
  return exclusive(async () => {
    const store = await openOutboxStore();
    const ids = pick(await store.list());
    for (const id of ids) await store.remove(id);
    if (ids.length > 0) await refreshOutbox();
  });
}

/**
 * Ação do agente (iniciar, concluir, impedimento): sempre pela fila, com ou sem rede, e a fila
 * sai em seguida. A tela mostra o status otimista que vem da fila. Não espera a passada em
 * andamento (só a limpeza do logout): com sinal fraco ela demora minutos, e o toque travaria.
 */
export async function submitWorkOrderAction(
  input: Parameters<typeof enqueueNative>[1],
): Promise<OutboxItem> {
  const item = await besideSyncPass(async () => {
    const store = await openOutboxStore();
    const queued = await enqueueNative(store, input);
    await refreshOutbox();
    return queued;
  });
  void syncOutbox();
  return item;
}
