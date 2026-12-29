import { ApiError } from '@alocidadao/api-client';
import type { AgentWorkOrderCard, AgentWorkOrderDetail } from '@alocidadao/shared';
import type { OutboxItem, WorkOrderActionPayload } from '../offline/outbox';
import type { AgentWorkOrderStore } from './work-order-store';

// Uma atualização da lista do agente, sem nada nativo (testável no Node).

const errorCode = (error: unknown) =>
  error instanceof ApiError ? (error.body as { code?: unknown } | null)?.code : undefined;

/** O detalhe dá 404 quando a atividade foi concluída, cancelada ou saiu da equipe. */
const isGone = (error: unknown) => error instanceof ApiError && error.status === 404;

/** Sessão recusada (401) ou vínculo encerrado (403 `not_a_member`): relê `me`. */
const needsMe = (error: unknown) =>
  error instanceof ApiError &&
  (error.status === 401 || (error.status === 403 && errorCode(error) === 'not_a_member'));

/** Detalhes baixados ao mesmo tempo. */
const DETAIL_CONCURRENCY = 4;

async function eachLimited<T>(
  list: readonly T[],
  limit: number,
  run: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < list.length) await run(list[next++]!);
  };
  await Promise.all(Array.from({ length: Math.min(limit, list.length) }, worker));
}

export interface AgentRefreshDeps {
  store: AgentWorkOrderStore;
  /** Prefeituras de `me.agentTenants`. */
  tenants: readonly string[];
  fetchList(tenantId: string): Promise<AgentWorkOrderCard[]>;
  fetchDetail(tenantId: string, id: string): Promise<AgentWorkOrderDetail>;
  /** Itens da fila, para achar as ações do agente já enviadas. */
  listOutbox(): Promise<OutboxItem[]>;
  /** Tira da fila as ações enviadas que a lista do servidor já mostra. */
  removeSent(ids: readonly string[]): Promise<void>;
  /** Relê `me` (no máximo uma vez por atualização). */
  refreshMe(): Promise<void>;
  /** Cartões gravados: a tela relê o cache antes dos detalhes. */
  onListsSaved?(): Promise<void>;
  /** Guarda as fotos do cidadão do detalhe, para abrir sem internet (#22). */
  syncPhotos?(detail: AgentWorkOrderDetail): Promise<unknown>;
  /**
   * Quando cada detalhe foi baixado nesta sessão (P2). Com ele, só sai de novo o detalhe que
   * falta, cujo cartão mudou ou que passou de `DETAIL_MAX_AGE_MS`. Sem ele, baixa todos.
   */
  detailFetchedAt?: Map<string, number>;
  /** "Puxar para atualizar": baixa todos os detalhes. */
  force?: boolean;
  now?: () => number;
}

/** Idade máxima do detalhe guardado: o que o cartão não mostra (instrução do gestor) muda. */
export const DETAIL_MAX_AGE_MS = 30 * 60_000;

/**
 * O cartão da lista não bate mais com o detalhe guardado: status, atribuição, prazo, relatos,
 * roteiro ou contestação mudaram no servidor.
 */
export function cardChanged(card: AgentWorkOrderCard, detail: AgentWorkOrderDetail): boolean {
  return (
    card.status !== detail.status ||
    card.statusChangedAt !== detail.statusChangedAt ||
    card.assignedAt !== detail.assignedAt ||
    card.dueAt !== detail.dueAt ||
    card.reportCount !== detail.reportCount ||
    JSON.stringify(card.route ?? null) !== JSON.stringify(detail.route ?? null) ||
    (card.contested !== undefined && card.contested !== (detail.contest != null))
  );
}

/** Se o detalhe desta atividade precisa sair de novo nesta atualização. */
async function needsDetail(deps: AgentRefreshDeps, card: AgentWorkOrderCard): Promise<boolean> {
  const fetchedAt = deps.detailFetchedAt;
  if (deps.force || !fetchedAt) return true;
  const at = fetchedAt.get(card.id);
  if (at === undefined || (deps.now ?? Date.now)() - at > DETAIL_MAX_AGE_MS) return true;
  const cached = await deps.store.detail(card.id);
  return cached === null || cardChanged(card, cached);
}

/** Ações do agente enviadas (`done`) nesta prefeitura. */
async function sentActionIds(deps: AgentRefreshDeps, tenantId: string): Promise<string[]> {
  return (await deps.listOutbox())
    .filter(
      (item) =>
        item.kind === 'work_order_action' &&
        item.status === 'done' &&
        (item.payload as Partial<WorkOrderActionPayload> | null)?.tenantId === tenantId,
    )
    .map((item) => item.id);
}

/**
 * Atualiza o cache com a lista de cada prefeitura e depois baixa o detalhe de cada atividade
 * (404 tira a atividade do cache). Ação enviada só vale na lista até a próxima lista da
 * prefeitura chegar: as que já estavam enviadas antes do pedido saem da fila, porque a
 * resposta já as mostra. Devolve `failed` quando alguma lista não veio.
 */
export async function refreshAgentWorkOrders(deps: AgentRefreshDeps): Promise<{ failed: boolean }> {
  const { store } = deps;
  let failed = false;
  let meStale = false;
  const fetched: AgentWorkOrderCard[] = [];

  for (const tenantId of deps.tenants) {
    try {
      // Antes do pedido: uma ação enviada depois dele ainda pode faltar na resposta.
      const sent = await sentActionIds(deps, tenantId);
      const list = await deps.fetchList(tenantId);
      await store.replaceTenant(tenantId, list, { prune: false });
      if (sent.length > 0) await deps.removeSent(sent);
      fetched.push(...list);
    } catch (cause) {
      failed = true;
      if (needsMe(cause)) meStale = true;
      console.warn('Falha ao atualizar as atividades', tenantId, cause);
    }
  }
  await store.keepTenants(deps.tenants, { prune: false });
  await deps.onListsSaved?.();

  const pending: AgentWorkOrderCard[] = [];
  for (const card of fetched) if (await needsDetail(deps, card)) pending.push(card);

  await eachLimited(pending, DETAIL_CONCURRENCY, async (card) => {
    let detail: AgentWorkOrderDetail;
    try {
      detail = await deps.fetchDetail(card.tenantId, card.id);
      await store.saveDetail(detail);
      deps.detailFetchedAt?.set(card.id, (deps.now ?? Date.now)());
    } catch (cause) {
      // Concluída ou cancelada no meio do caminho: sai do cache (não é erro).
      if (isGone(cause)) {
        await store.remove(card.id, { prune: false });
        deps.detailFetchedAt?.delete(card.id);
      } else if (needsMe(cause)) meStale = true;
      return;
    }
    // As fotos vêm logo depois, na mesma vez do detalhe. Falha aqui não derruba a atualização:
    // a atividade só fica "Ainda não disponível sem internet" até a próxima.
    try {
      await deps.syncPhotos?.(detail);
    } catch (cause) {
      console.warn('Falha ao guardar as fotos da atividade', card.id, cause);
    }
  });

  // As fotos das atividades que saíram: uma limpeza só, no fim (P8).
  await store.prunePhotos();
  if (meStale) await deps.refreshMe().catch(() => undefined);
  return { failed };
}
