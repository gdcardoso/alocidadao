import {
  distanceMeters,
  type AgentWorkOrderCard,
  type AgentWorkOrderDetail,
  type GeoPoint,
} from '@alocidadao/shared';
import NetInfo from '@react-native-community/netinfo';
import { useFocusEffect } from 'expo-router';
import { AppState } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { sessionApi } from '../auth/native-session';
import { useSession } from '../auth/use-session';
import { getRoughPoint } from '../lib/location';
import { isOnline } from '../lib/net-info';
import { onOutboxSynced, removeSentAgentActions } from '../offline/outbox-service';
import { openAppDatabase, openOutboxStore } from '../offline/sqlite-outbox-store';
import { stalledSendsWarning } from '../offline/storage-health';
import { useOutbox } from '../offline/use-outbox-sync';
import {
  offlineBanner,
  staleBanner,
  pendingSendCount,
  teamHeader,
  toAgentList,
  type AgentList,
} from './agent-view';
import { refreshAgentWorkOrders } from './agent-refresh';
import { nativePhotoFiles } from './native-photo-files';
import { SqliteAgentPhotoCache } from './photo-cache';
import { AgentWorkOrderStore } from './work-order-store';

// Lista do agente (A1): cache no SQLite, atualizado de todas as prefeituras do agente.

/** Fotos do cidadão guardadas no aparelho (#22). */
export async function openPhotoCache(): Promise<SqliteAgentPhotoCache> {
  return new SqliteAgentPhotoCache(await openAppDatabase(), nativePhotoFiles);
}

/** Cache das atividades no banco do app, com as fotos guardadas de cada uma. */
/** Deslocamento mínimo para a lista refazer as distâncias (P6). */
const HERE_MIN_MOVE_M = 50;

/** Quando cada detalhe foi baixado nesta sessão do app (P2): os outros não saem de novo. */
const detailFetchedAt = new Map<string, number>();

export async function openAgentStore(): Promise<AgentWorkOrderStore> {
  const db = await openAppDatabase();
  return new AgentWorkOrderStore(db, Date.now, new SqliteAgentPhotoCache(db, nativePhotoFiles));
}

/** O agente abriu o detalhe: a atividade deixa de ser "Nova" (até ser reagendada). */
export async function markWorkOrderSeen(id: string, assignedAt: string): Promise<void> {
  await (await openAgentStore()).markSeen(id, assignedAt);
}

/** Detalhe guardado no cache (para abrir sem rede). */
export async function cachedWorkOrderDetail(id: string): Promise<AgentWorkOrderDetail | null> {
  return (await openAgentStore()).detail(id);
}

/**
 * `loading`: lendo o cache ou na primeira atualização. `unavailable`: sem cache e sem
 * atualização (sem rede ou com erro): "Não foi possível carregar as atividades.".
 */
export type AgentListPhase = 'loading' | 'ready' | 'unavailable';

export interface AgentWorkOrdersState {
  list: AgentList;
  phase: AgentListPhase;
  refreshing: boolean;
  /** A última atualização falhou (a lista do cache continua na tela). */
  error: boolean;
  refresh(): Promise<void>;
  online: boolean;
  /** Posição do aparelho (o agente no mapa); `null` sem localização. */
  here: GeoPoint | null;
  /** Faixa offline da A1 (`null` com rede). */
  banner: string | null;
  /** Nome da equipe ou `{n} equipes`; `null` sem atividades. */
  team: string | null;
  /** Envios parados há muito tempo (ou muitos): procurar internet (#22). */
  stalled: string | null;
}

/**
 * Atividades do agente para a A1. Lê o cache na hora; com rede, atualiza de todas as
 * prefeituras de `me.agentTenants` (ao abrir, ao voltar a rede, depois de cada passada da fila
 * com envio e no "puxar para atualizar") e baixa o detalhe de cada atividade para o cache.
 */
export function useAgentWorkOrders(): AgentWorkOrdersState {
  const { me, refreshMe } = useSession();
  const { items: queue } = useOutbox();
  const [cards, setCards] = useState<AgentWorkOrderCard[] | null>(null);
  const [seen, setSeen] = useState<ReadonlySet<string>>(() => new Set());
  const [ready, setReady] = useState<ReadonlySet<string> | undefined>(undefined);
  const [here, setHere] = useState<GeoPoint | null>(null);
  const [online, setOnline] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState(false);
  const [attempted, setAttempted] = useState(false);
  const [synced, setSynced] = useState(false);
  const [updatedAt, setUpdatedAt] = useState<number | null>(null);
  // Referência dos tempos relativos ("há 10 min"), renovada a cada leitura do cache.
  const [now, setNow] = useState(() => new Date());

  const tenantKey = me ? me.agentTenants.map((t) => t.tenantId).join(',') : null;
  const tenantsRef = useRef<string[] | null>(null);
  const refreshMeRef = useRef(refreshMe);
  useEffect(() => {
    refreshMeRef.current = refreshMe;
  }, [refreshMe]);

  const reloadCache = useCallback(async () => {
    const store = await openAgentStore();
    const [list, keys, offlineReady, lastUpdated] = await Promise.all([
      store.list(),
      store.seenKeys(),
      store.offlineReadyIds(),
      store.lastUpdatedAt(),
    ]);
    setCards(list);
    setUpdatedAt(lastUpdated);
    setSeen(keys);
    setReady(offlineReady);
    setNow(new Date());
  }, []);

  const readHere = useCallback(async () => {
    // Leitura de fundo (a distância): sem a tela do Google, que tirava o app da frente e
    // disparava outra atualização (M01).
    const current = await getRoughPoint();
    // Andou menos de 50 m: fica a posição anterior, e a lista não é refeita à toa (P6).
    if ('point' in current) {
      const next = current.point;
      setHere((prev) => (prev && distanceMeters(prev, next) < HERE_MIN_MOVE_M ? prev : next));
    }
    // Sem permissão a distância some; GPS sem resposta mantém a última posição.
    else if (current.error === 'permission_denied') setHere(null);
  }, []);

  /** "Puxar para atualizar" ou "Tentar de novo" pedido: a próxima passada baixa todos os detalhes. */
  const forceNext = useRef(false);

  /** Uma atualização: listas de todas as prefeituras, depois os detalhes. */
  const pass = useCallback(async () => {
    // A posição vem à parte: esperar o GPS não segura o "atualizando".
    void readHere().catch(() => undefined);
    const tenants = tenantsRef.current;
    if (!(await isOnline())) {
      setAttempted(true);
      return;
    }
    // Sem `me` (app aberto sem rede) não se sabe as prefeituras: fica o cache. Com a rede de
    // volta, busca `me`; as prefeituras chegam por ele e disparam a atualização.
    if (tenants === null) {
      // Enquanto `me` chega, a A1 mostra "carregando" (não "Não foi possível carregar"). Com
      // `me`, as prefeituras disparam a próxima atualização, que desliga o `refreshing`.
      setRefreshing(true);
      const ok = await refreshMeRef.current().then(
        () => true,
        (cause: unknown) => {
          console.warn('Falha ao buscar o usuário', cause);
          return false;
        },
      );
      if (!ok) setRefreshing(false);
      setAttempted(true);
      return;
    }
    setRefreshing(true);
    const force = forceNext.current;
    forceNext.current = false;
    try {
      const { failed } = await refreshAgentWorkOrders({
        store: await openAgentStore(),
        tenants,
        fetchList: (tenantId) => sessionApi.agentWorkOrders(tenantId),
        fetchDetail: (tenantId, id) => sessionApi.agentWorkOrder(tenantId, id),
        listOutbox: async () => (await openOutboxStore()).list(),
        removeSent: removeSentAgentActions,
        refreshMe: () => refreshMeRef.current(),
        onListsSaved: reloadCache,
        syncPhotos: async (detail) => (await openPhotoCache()).sync(detail),
        detailFetchedAt,
        force,
      });
      await reloadCache();
      setError(failed);
      if (!failed) setSynced(true);
    } catch (cause) {
      console.warn('Falha ao atualizar as atividades', cause);
      setError(true);
    } finally {
      setRefreshing(false);
      setAttempted(true);
    }
  }, [readHere, reloadCache]);

  // Uma atualização por vez; um pedido durante a atual roda de novo no fim (ex.: `me` mudou).
  const running = useRef<Promise<void> | null>(null);
  const again = useRef(false);
  const update = useCallback((): Promise<void> => {
    if (running.current) {
      again.current = true;
      return running.current;
    }
    const run = async () => {
      do {
        again.current = false;
        await pass();
      } while (again.current);
    };
    running.current = run().finally(() => {
      running.current = null;
    });
    return running.current;
  }, [pass]);
  /** Pedido da pessoa (puxar a lista, "Tentar de novo"): baixa também todos os detalhes. */
  const refresh = useCallback((): Promise<void> => {
    forceNext.current = true;
    return update();
  }, [update]);

  // Ao abrir e quando as prefeituras do agente mudam (ex.: vínculo encerrado): atualiza. Cada
  // atualização também relê a posição do aparelho (mesmo sem rede).
  useEffect(() => {
    tenantsRef.current = tenantKey === null ? null : tenantKey.split(',').filter(Boolean);
    void update();
  }, [tenantKey, update]);

  // Ao abrir e ao voltar para a tela (ex.: depois do detalhe), relê o cache e as atividades
  // abertas: sem rede, a lista já aparece.
  useFocusEffect(
    useCallback(() => {
      void (async () => {
        try {
          await reloadCache();
        } catch (cause) {
          console.warn('Falha ao ler o cache das atividades', cause);
          setCards((prev) => prev ?? []);
        }
      })();
    }, [reloadCache]),
  );

  // Rede: a faixa offline e a atualização quando o sinal volta.
  const wasOnline = useRef(true);
  useEffect(
    () =>
      NetInfo.addEventListener((state) => {
        const next = state.isConnected === true && state.isInternetReachable !== false;
        setOnline(next);
        if (next && !wasOnline.current) void update();
        wasOnline.current = next;
      }),
    [update],
  );

  // Volta ao primeiro plano (ex.: toque na push "Novo roteiro" com o app aberto): atualiza, para a
  // atividade ou o roteiro novo aparecer sem puxar a lista (#13).
  useEffect(() => {
    const sub = AppState.addEventListener('change', (state) => {
      if (state === 'active') void update();
    });
    return () => sub.remove();
  }, [update]);

  // A fila enviou algo: o servidor já tem o status novo.
  useEffect(
    () =>
      onOutboxSynced(({ sent }) => {
        if (sent > 0) void update();
      }),
    [update],
  );

  const list = useMemo(
    () => toAgentList({ cards: cards ?? [], queue, seen, here, now, ready }),
    [cards, queue, seen, here, now, ready],
  );

  let phase: AgentListPhase;
  if (cards === null) phase = 'loading';
  else if (cards.length > 0 || synced) phase = 'ready';
  // Sem `me` (app aberto sem rede) não há atualização a esperar.
  else if ((!attempted && tenantKey !== null) || refreshing) phase = 'loading';
  else phase = 'unavailable';

  return {
    list,
    phase,
    refreshing,
    error,
    refresh,
    online,
    here,
    banner:
      offlineBanner(online, pendingSendCount(queue)) ??
      (cards && cards.length > 0 ? staleBanner(error, online, updatedAt, now) : null),
    team: teamHeader(cards ?? []),
    stalled: stalledSendsWarning(queue, now.getTime()),
  };
}
