import NetInfo from '@react-native-community/netinfo';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';
import {
  getOutboxSnapshot,
  refreshOutbox,
  removeOutboxItem,
  subscribeOutbox,
  syncOutbox,
  syncOutboxNow,
} from './outbox-service';

/**
 * Dispara a fila ao abrir, ao ganhar rede e ao voltar ao primeiro plano (nos dois últimos, sem
 * esperar o fim da espera entre tentativas). Montado uma vez, no
 * layout das telas de quem está logado. Com `enabled: false` (aceite dos Termos pendente) a fila
 * fica parada: o servidor recusaria tudo.
 */
export function useOutboxSync(enabled = true): void {
  useEffect(() => {
    if (!enabled) return;
    void refreshOutbox().catch((error: unknown) => console.warn('Falha ao ler a fila', error));
    void syncOutbox();
    // A espera dos pendentes só sai quando a rede volta (estava sem e ficou com): as outras
    // mudanças de rede (Wi-Fi para dados, qualidade) só disparam a passada.
    let online: boolean | null = null;
    const unsubscribeNet = NetInfo.addEventListener((state) => {
      const now = state.isConnected === true && state.isInternetReachable !== false;
      const cameBack = now && online === false;
      online = now;
      if (!now) return;
      void (cameBack ? syncOutboxNow() : syncOutbox());
    });
    const sub = AppState.addEventListener('change', (s) => {
      if (s === 'active') void syncOutboxNow();
    });
    return () => {
      unsubscribeNet();
      sub.remove();
    };
  }, [enabled]);
}

/** A fila para as telas: itens, estado da passada e as ações. */
export function useOutbox() {
  const snapshot = useSyncExternalStore(subscribeOutbox, getOutboxSnapshot);
  return {
    ...snapshot,
    syncNow: syncOutbox,
    refresh: refreshOutbox,
    remove: removeOutboxItem,
  };
}
