import type { CategoryOption, GeoPoint, LocateResponse, Zone } from '@alocidadao/shared';
import * as Location from 'expo-location';
import { router, useNavigation, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { sessionApi } from '../auth/native-session';
import { getCurrentPoint } from '../lib/location';
import { isOnline } from '../lib/net-info';
import type { OutboxMunicipality } from '../offline/outbox';
import { clearDraftPhotos, openAppDatabase } from '../offline/sqlite-outbox-store';
import { ConfirmDialog } from '../ui/ConfirmDialog';
import {
  chooseCategory,
  formatAddress,
  hasDraftData,
  type LocationPhase,
  type NewRequestDraft,
} from './new-request';
import { PlaceCache, placeFromLocate } from './place-cache';
import {
  NewRequestActionsContext,
  NewRequestStateContext,
  type CategoriesState,
  type LocateServed,
  type NewRequestActions,
  type NewRequestState,
  type BlockedAction,
} from './use-new-request';

const PERMISSION_ROUTE = '/(app)/permissao-local';
const NOT_SERVED_ROUTE = '/(app)/nao-atende';
const PARENT_LAYOUT = '/(app)';

/** Sem rede, o geocodificador do Android pode não responder nunca: depois disto, desiste. */
const ADDRESS_TIMEOUT_MS = 8000;

async function addressFor(point: GeoPoint): Promise<string | null> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<null>((resolve) => {
    timer = setTimeout(() => resolve(null), ADDRESS_TIMEOUT_MS);
  });
  try {
    const lookup = Location.reverseGeocodeAsync({ latitude: point.lat, longitude: point.lng }).then(
      ([first]) => (first ? formatAddress(first) : null),
    );
    return await Promise.race([lookup, timeout]);
  } catch {
    // Sem rede ou sem serviço de endereço: a pílula pede para conferir o ponto no mapa.
    return null;
  } finally {
    clearTimeout(timer);
  }
}

const EMPTY_DRAFT: NewRequestDraft = {
  photos: [],
  category: null,
  gps: null,
  location: null,
  address: null,
  description: '',
  problemId: undefined,
  answers: {},
  anonymous: false,
};

/**
 * Estado da Nova enquanto a pilha `nova/` existe: rascunho, local, atividades da prefeitura e a
 * abertura (permissão → GPS → `locate`). Desmontar a pilha zera tudo, fotos de rascunho inclusive.
 */
export function NewRequestProvider({ children }: { children: ReactNode }) {
  const [draft, setDraft] = useState<NewRequestDraft>(EMPTY_DRAFT);
  const [zone, setZone] = useState<Zone | null>(null);
  const [locationPhase, setLocationPhase] = useState<LocationPhase>('locating');
  const [addressLookedUp, setAddressLookedUp] = useState<GeoPoint | null>(null);
  const [categories, setCategories] = useState<CategoriesState>({ phase: 'loading' });
  const [permission, setPermission] = useState<NewRequestState['permission']>('checking');
  // Saída já decidida: navega no efeito, depois que a prevenção do descarte saiu.
  const [exit, setExit] = useState<(() => void) | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Ação bloqueada pela confirmação, repetida ao descartar; `null` quando veio do Fechar.
  const pendingAction = useRef<BlockedAction | null>(null);
  // Navegação da pilha pai (`(app)`), onde a rota `nova` está: um voltar dado nela tira a pilha
  // inteira. A do próprio layout é a da pilha `nova/`, onde um voltar só tira o passo de cima.
  const navigation = useNavigation(PARENT_LAYOUT);

  useEffect(() => {
    exit?.();
  }, [exit]);

  const leave = useCallback((go: () => void) => setExit(() => go), []);

  const goNotServed = useCallback(
    (municipality: OutboxMunicipality | null) => {
      leave(() =>
        router.replace({
          pathname: NOT_SERVED_ROUTE,
          params: municipality
            ? {
                name: municipality.name,
                state: municipality.state,
                ibgeCode: municipality.ibgeCode,
              }
            : {},
        } as Href),
      );
    },
    [leave],
  );

  const showServed = useCallback((served: LocateServed) => {
    setCategories({ phase: 'ready', list: served.categories });
    void openAppDatabase()
      .then((db) => new PlaceCache(db).save(placeFromLocate(served, Date.now())))
      .catch(() => undefined);
  }, []);

  /** Tipos da prefeitura do ponto; sem rede (ou sem resposta), os da última prefeitura. */
  const loadCategories = useCallback(
    async (point: GeoPoint | null) => {
      const db = await openAppDatabase();
      const cache = new PlaceCache(db);
      if (point && (await isOnline())) {
        let located: LocateResponse | null = null;
        try {
          located = await sessionApi.locate(point);
        } catch {
          located = null;
        }
        if (located?.status === 'not_served') {
          goNotServed(located.municipality);
          return;
        }
        if (located?.status === 'served') {
          setCategories({ phase: 'ready', list: located.categories });
          await cache.save(placeFromLocate(located, Date.now())).catch(() => undefined);
          return;
        }
      }
      const cached = await cache.load().catch(() => null);
      setCategories(cached ? { phase: 'ready', list: cached.categories } : { phase: 'missing' });
    },
    [goNotServed],
  );

  const lookUpAddress = useCallback((point: GeoPoint) => {
    void addressFor(point).then((address) => {
      setDraft((d) => (d.location === point ? { ...d, address } : d));
      setAddressLookedUp(point);
    });
  }, []);

  const locate = useCallback(async () => {
    setLocationPhase('locating');
    const current = await getCurrentPoint();
    if ('error' in current) {
      setLocationPhase('unavailable');
      await loadCategories(null);
      return;
    }
    const { point } = current;
    setDraft((d) => ({ ...d, gps: point, location: point, address: null }));
    setLocationPhase('ready');
    lookUpAddress(point);
    await loadCategories(point);
  }, [loadCategories, lookUpAddress]);

  const setLocation = useCallback(
    (point: GeoPoint) => {
      setDraft((d) => ({ ...d, location: point, address: null }));
      lookUpAddress(point);
    },
    [lookUpAddress],
  );

  // Abertura: sem permissão de localização, vai para a tela que pede; com ela, lê o local.
  useEffect(() => {
    let active = true;
    void (async () => {
      const current = await Location.getForegroundPermissionsAsync();
      if (!active) return;
      if (!current.granted) {
        leave(() => router.replace(PERMISSION_ROUTE as Href));
        return;
      }
      setPermission('granted');
      await locate();
    })();
    return () => {
      active = false;
    };
  }, [leave, locate]);

  // As fotos de rascunho de uma abertura anterior não servem mais; ao sair, as desta também não.
  useEffect(() => {
    clearDraftPhotos();
    return clearDraftPhotos;
  }, []);

  const askDiscard = useCallback((action: BlockedAction | null) => {
    pendingAction.current = action;
    setConfirmDiscard(true);
  }, []);
  const endAsking = () => {
    setConfirmDiscard(false);
    const action = pendingAction.current;
    pendingAction.current = null;
    return action;
  };

  // Lido por ref: as ações ficam estáveis quando o rascunho passa de vazio a preenchido.
  const dirty = useRef(false);
  useEffect(() => {
    dirty.current = hasDraftData(draft);
  }, [draft]);
  const close = useCallback(() => {
    if (dirty.current) askDiscard(null);
    else navigation.goBack();
  }, [askDiscard, navigation]);

  // A ação é repetida a partir da rota `nova` na pilha pai: repetida de uma tela de dentro, um
  // voltar só tiraria o passo de cima, em vez de sair da Nova.
  const discard = () => {
    const action = endAsking();
    leave(() => (action ? navigation.dispatch(action) : navigation.goBack()));
  };

  const chooseActivity = useCallback(
    (category: CategoryOption) => setDraft((d) => chooseCategory(d, category)),
    [],
  );

  const actions = useMemo<NewRequestActions>(
    () => ({
      setDraft,
      chooseActivity,
      setZone,
      retryLocate: locate,
      setLocation,
      showServed,
      leave,
      goNotServed,
      close,
      askDiscard,
    }),
    [chooseActivity, locate, setLocation, showServed, leave, goNotServed, close, askDiscard],
  );

  const state = useMemo<NewRequestState>(
    () => ({
      draft,
      locationPhase,
      addressLookedUp,
      categories,
      zone,
      permission,
      exiting: exit !== null,
    }),
    [draft, locationPhase, addressLookedUp, categories, zone, permission, exit],
  );

  return (
    <NewRequestActionsContext value={actions}>
      <NewRequestStateContext value={state}>{children}</NewRequestStateContext>
      <ConfirmDialog
        visible={confirmDiscard}
        title="Descartar esta solicitação?"
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        destructive
        onConfirm={discard}
        onCancel={endAsking}
      />
    </NewRequestActionsContext>
  );
}
