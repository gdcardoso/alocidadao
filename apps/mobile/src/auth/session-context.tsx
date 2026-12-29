import { ApiError } from '@alocidadao/api-client';
import type { MeResponse, SessionTokens } from '@alocidadao/shared';
import NetInfo from '@react-native-community/netinfo';
import { router } from 'expo-router';
import { AppState } from 'react-native';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { nativePhotoFiles } from '../agent/native-photo-files';
import { SqliteAgentPhotoCache } from '../agent/photo-cache';
import { AgentWorkOrderStore } from '../agent/work-order-store';
import { registerDevice } from '../lib/register-device';
import { secureStore } from '../lib/secure-store';
import { setBackgroundSync } from '../offline/background-sync';
import { removeOutboxItemsWhere } from '../offline/outbox-service';
import { clearOfflineData, openAppDatabase } from '../offline/sqlite-outbox-store';
import {
  APP_MODE_KEY,
  CITIZEN_HOME_ROUTE,
  endedAgentItemIds,
  hasAgentRole,
  homeFor,
  modeAfterMeUpdate,
  startMode,
  storedModeValue,
  type AppMode,
} from './app-mode';
import { OUTBOX_OWNER_KEY } from './login-flow';
import { session, sessionApi, setTermsRequiredHandler } from './native-session';
import { restoreSession, signInWithOwnerCheck, signOutSafely } from './session-flow';
import { SessionContext, type SessionStatus, type SignOutOptions } from './use-session';

const isUnauthorized = (error: unknown) => error instanceof ApiError && error.status === 401;

/**
 * Na abertura, quanto esperar `me` antes de abrir logado com o que está guardado. Com sinal
 * fraco o pedido ficava até 30 s pendurado, com a pessoa olhando a tela de abertura (P1).
 */
const RESTORE_ME_TIMEOUT_MS = 6_000;

/** `me` com prazo próprio: no prazo, o pedido é cancelado e rejeita como falha de rede. */
function meWithin(ms: number): Promise<MeResponse> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  return sessionApi.me({ signal: controller.signal }).finally(() => clearTimeout(timer));
}

/** Grava o modo com o dono (sem `me`, o dono da fila, que é a pessoa logada). */
async function saveMode(mode: AppMode, userId: string | null): Promise<void> {
  try {
    const owner = userId ?? (await secureStore.getItem(OUTBOX_OWNER_KEY));
    if (owner) await secureStore.setItem(APP_MODE_KEY, storedModeValue(mode, owner));
  } catch (error) {
    // Sem gravar, a próxima abertura volta ao modo padrão; nada a mostrar.
    console.warn('Falha ao gravar o modo do app', error);
  }
}

/** Modo ao abrir ou entrar (ver `startMode`); grava o resultado para a próxima abertura. */
async function initialMode(me: MeResponse | null) {
  const [raw, outboxOwner] = await Promise.all([
    secureStore.getItem(APP_MODE_KEY).catch(() => null),
    secureStore.getItem(OUTBOX_OWNER_KEY).catch(() => null),
  ]);
  const start = startMode({ raw, me, outboxOwner });
  // Com `me`, o modo resolvido passa a ser desta pessoa (um modo de outra pessoa não fica).
  if (me) void saveMode(start.mode, me.id);
  return start;
}

/** Sessão do app para as telas: lê o token guardado na abertura e acompanha login e saída. */
export function SessionProvider({ children }: { children: ReactNode }) {
  const [status, setStatus] = useState<SessionStatus>('loading');
  const [me, setMe] = useState<MeResponse | null>(null);
  const [mode, setModeState] = useState<AppMode>('citizen');
  const [agentAccessEnded, setAgentAccessEnded] = useState(false);
  const modeRef = useRef(mode);
  useEffect(() => {
    modeRef.current = mode;
  }, [mode]);

  const dropSession = useCallback(async () => {
    // A API recusou a sessão: limpa só o token (a fila fica para o mesmo dono, se voltar).
    await session.signOut().catch(() => undefined);
    setMe(null);
    setStatus('signedOut');
  }, []);

  useEffect(() => {
    let active = true;
    void (async () => {
      const restored = await restoreSession({
        store: secureStore,
        hasTokens: () => session.isSignedIn(),
        fetchMe: () => meWithin(RESTORE_ME_TIMEOUT_MS),
        clearOfflineData,
        dropTokens: () => session.signOut(),
        isUnauthorized,
      });
      if (!active) return;
      if (restored.status === 'signedOut') {
        setStatus('signedOut');
        return;
      }
      // O modo vem antes de `signedIn`: o `index` redireciona para a tela inicial dele.
      const start = await initialMode(restored.me);
      if (!active) return;
      setModeState(start.mode);
      setAgentAccessEnded(start.agentAccessEnded);
      setMe(restored.me);
      setStatus('signedIn');
      if (restored.me) void registerDevice();
    })();
    return () => {
      active = false;
    };
  }, []);

  const refreshMe = useCallback(async () => {
    try {
      setMe(await sessionApi.me());
    } catch (error) {
      if (isUnauthorized(error)) await dropSession();
      else throw error;
    }
  }, [dropSession]);

  // Aberto sem `me` (sem rede, servidor lento ou fora): busca de novo quando a rede volta e
  // quando o app volta ao primeiro plano, e registra o aparelho quando chegar.
  useEffect(() => {
    if (status !== 'signedIn' || me !== null) return;
    let trying = false;
    const retry = () => {
      if (trying) return;
      trying = true;
      void sessionApi
        .me()
        .then(
          (current) => {
            setMe(current);
            void registerDevice();
          },
          async (error: unknown) => {
            if (isUnauthorized(error)) await dropSession();
          },
        )
        .finally(() => {
          trying = false;
        });
    };
    retry();
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      if (state.isConnected === true && state.isInternetReachable !== false) retry();
    });
    const sub = AppState.addEventListener('change', (next) => {
      if (next === 'active') retry();
    });
    return () => {
      unsubscribeNet();
      sub.remove();
    };
  }, [status, me, dropSession]);

  // 403 `terms_required` em qualquer chamada: `me` volta com `termsAccepted: false` e o
  // layout leva à tela de aceite.
  useEffect(() => {
    setTermsRequiredHandler(() => void refreshMe().catch(() => undefined));
    return () => setTermsRequiredHandler(null);
  }, [refreshMe]);

  const signIn = useCallback(async (tokens: SessionTokens) => {
    const current = await signInWithOwnerCheck({
      store: secureStore,
      saveTokens: () => session.signIn(tokens),
      fetchMe: () => sessionApi.me(),
      clearOfflineData,
      undoTokens: () => session.signOut(),
    });
    const start = await initialMode(current);
    setModeState(start.mode);
    setAgentAccessEnded(start.agentAccessEnded);
    setMe(current);
    setStatus('signedIn');
    // A permissão de notificação é pedida com contexto, no cartão das listas (M06).
    void registerDevice();
  }, []);

  const signOut = useCallback(async (opts: SignOutOptions = {}) => {
    try {
      await signOutSafely({
        store: secureStore,
        dropTokens: () => session.signOut(),
        clearOfflineData: (opts.clearOfflineData ?? true) ? clearOfflineData : null,
        // Sem tela para mostrar: fica no log; o próximo login apaga o que sobrou.
        onError: (error) => console.warn('Falha ao limpar os dados do aparelho na saída', error),
      });
    } finally {
      // Sem sessão não há o que enviar nem atualizar com o app fechado.
      void setBackgroundSync(false).catch((error: unknown) =>
        console.warn('Falha ao cancelar o envio em segundo plano', error),
      );
      setMe(null);
      setStatus('signedOut');
    }
  }, []);

  // `me` atualizado sem vínculo de agente, no modo agente: volta ao modo cidadão com o aviso.
  useEffect(() => {
    if (status !== 'signedIn') return;
    // Atividades guardadas de prefeituras em que a pessoa não é mais agente (desligada ou
    // prefeitura fora do sistema) saem do aparelho, mesmo sem a tela do agente abrir de novo.
    if (me) {
      const tenantIds = me.agentTenants.map((tenant) => tenant.tenantId);
      void openAppDatabase()
        .then((db) =>
          // Com as fotos guardadas: as das atividades que saem vão junto.
          new AgentWorkOrderStore(
            db,
            Date.now,
            new SqliteAgentPhotoCache(db, nativePhotoFiles),
          ).keepOnlyAgentTenants(tenantIds),
        )
        .catch((error: unknown) =>
          console.warn('Falha ao apagar as atividades de prefeituras encerradas', error),
        );
    }
    // Sem vínculo, as ações recusadas por isso não aparecem em lugar nenhum: saem da fila.
    if (me && !hasAgentRole(me)) {
      void removeOutboxItemsWhere((items) => endedAgentItemIds(me, items)).catch((error: unknown) =>
        console.warn('Falha ao tirar da fila as ações do agente encerrado', error),
      );
    }
    const after = modeAfterMeUpdate(modeRef.current, me);
    if (!after.agentAccessEnded) return;
    modeRef.current = after.mode;
    setModeState(after.mode);
    setAgentAccessEnded(true);
    void saveMode(after.mode, me?.id ?? null);
    router.replace(CITIZEN_HOME_ROUTE);
  }, [status, me]);

  const setMode = useCallback(
    async (next: AppMode) => {
      // Sem vínculo de agente não há modo agente.
      if (next === 'agent' && me && !hasAgentRole(me)) return;
      modeRef.current = next;
      setModeState(next);
      await saveMode(next, me?.id ?? null);
      router.replace(homeFor(next));
    },
    [me],
  );

  const dismissAgentAccessEnded = useCallback(() => setAgentAccessEnded(false), []);

  const isAgent = me ? hasAgentRole(me) : mode === 'agent';

  const value = useMemo(
    () => ({
      status,
      me,
      refreshMe,
      signIn,
      signOut,
      mode,
      setMode,
      isAgent,
      agentAccessEnded,
      dismissAgentAccessEnded,
    }),
    [
      status,
      me,
      refreshMe,
      signIn,
      signOut,
      mode,
      setMode,
      isAgent,
      agentAccessEnded,
      dismissAgentAccessEnded,
    ],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
