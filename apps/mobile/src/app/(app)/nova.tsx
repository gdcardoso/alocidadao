import {
  MAX_PHOTOS_PER_REQUEST,
  PROBLEM_OTHER,
  descriptionRequired,
  descriptionVisible,
  type CategoryOption as Category,
  type Zone,
  type GeoPoint,
  type LocateResponse,
  type SimilarOccurrence,
} from '@alocidadao/shared';
import { randomUUID } from 'expo-crypto';
import * as Location from 'expo-location';
import { router, useFocusEffect, useNavigation, usePreventRemove, type Href } from 'expo-router';
import { MapPin, MessageSquarePlus, Plus, Send, Trash2, WifiOff } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  Platform,
  Pressable,
  ScrollView,
  Text,
  View,
  useWindowDimensions,
  type ScrollViewInstance,
} from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { homeFor } from '../../auth/app-mode';
import { OUTBOX_OWNER_KEY } from '../../auth/login-flow';
import { sessionApi } from '../../auth/native-session';
import { useSession } from '../../auth/use-session';
import { takeAdjustedLocation } from '../../citizen/adjust-channel';
import { offerSimilar, takeSimilarAnswer } from '../../citizen/similar-channel';
import { SimilarPrompt } from '../../components/SimilarPrompt';
import {
  MAX_DESCRIPTION_LENGTH,
  buildCreateInput,
  canSubmit,
  missingForSubmit,
  checkAfterLocate,
  chooseCategory,
  closestSimilar,
  draftErrors,
  isLinkOnly,
  decideFlow,
  formatAddress,
  draftPlaceText,
  hasDraftData,
  sendMode,
  type NewRequestDraft,
} from '../../citizen/new-request';
import { PlaceCache, placeFromLocate } from '../../citizen/place-cache';
import { APP_OUTDATED, FORM_CHANGED } from '../../citizen/form-answers';
import { categoriesInZone, initialZone, zoneTabs } from '../../citizen/zones';
import { requestHref } from '../../citizen/requests-view';
import { PhotoCapture } from '../../components/photo-capture';
import { getCurrentPoint } from '../../lib/location';
import { isOnline } from '../../lib/net-info';
import { secureStore } from '../../lib/secure-store';
import type { OutboxMunicipality } from '../../offline/outbox';
import { submitCreateRequest, syncOutbox } from '../../offline/outbox-service';
import {
  clearDraftPhotos,
  keepDraftPhoto,
  openAppDatabase,
} from '../../offline/sqlite-outbox-store';
import { BottomSheet } from '../../ui/BottomSheet';
import { PrimaryButton, SecondaryButton } from '../../ui/Button';
import { CategoryOption } from '../../ui/CategoryOption';
import { Checkbox } from '../../ui/Checkbox';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import { FieldLabel } from '../../ui/FieldLabel';
import { Footer } from '../../ui/Footer';
import { FormFields, LinkButtons } from '../../ui/FormFields';
import { ProblemSelect } from '../../ui/ProblemSelect';
import { ScreenHeader } from '../../ui/ScreenHeader';
import { Screen } from '../../ui/Screen';
import { TextField } from '../../ui/TextField';
import { fonts, radius, space, makeStyles, useColors } from '../../ui/theme';
import { useFontScale } from '../../ui/use-font-scale';
import { useKeyboardHeight } from '../../ui/use-keyboard-height';
import { ZoneTabs } from '../../ui/ZoneTabs';
import { LiveText } from '../../ui/LiveText';
import { useAnnounce } from '../../ui/use-announce';

const PERMISSION_ROUTE = '/(app)/permissao-local';
const NOT_SERVED_ROUTE = '/(app)/nao-atende';
const ADJUST_ROUTE = '/(app)/ajustar-local';
const SIMILAR_ROUTE = '/(app)/solicitacao-parecida';
// Fluxo do cidadão: volta sempre à lista do cidadão.
const HOME_ROUTE = homeFor('citizen');

const SEND_ERROR = 'Não foi possível enviar a solicitação. Tente de novo.';
const CATEGORY_UNAVAILABLE = 'Este tipo de solicitação não está disponível nesta cidade.';
/** Recusas da abertura em que o formulário ou os problemas mudaram desde que a tela abriu. */
const FORM_REFUSALS: readonly string[] = [
  'form_changed',
  'form_invalid',
  'problem_invalid',
  'anonymous_not_allowed',
];

/**
 * A partir desta escala de fonte do sistema, a grade de tipos passa a 2 colunas. O degrau do
 * Android é 1,3 (depois de 1,15), mas chega como 1,2999…: o limite fica entre os dois.
 */
const LARGE_FONT_SCALE = 1.25;

type LocationPhase = 'locating' | 'ready' | 'unavailable';
type CategoriesState =
  { phase: 'loading' } | { phase: 'ready'; list: Category[] } | { phase: 'missing' };

/**
 * Momento do relato, lido no envio. Fica no módulo porque o lint `react(purity)` confunde o
 * handler `send` com código de render e acusa o `new Date()` dentro dele.
 */
const reportTime = () => new Date();

/** Fotos que o tipo aceita; antes de escolher, o máximo de sempre. */
function photoLimit(category: Category | null): number {
  return category ? Math.max(1, category.form.photos.max) : MAX_PHOTOS_PER_REQUEST;
}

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

/** Tela 5 · Nova solicitação, com o painel 5b de relato parecido. */
export default function NovaSolicitacao() {
  const styles = useStyles();
  const colors = useColors();
  const { me } = useSession();
  const navigation = useNavigation();
  const { width } = useWindowDimensions();
  const fontScale = useFontScale();
  const photoWidth = width - space.gutter * 2;

  const [draft, setDraft] = useState<NewRequestDraft>({
    photos: [],
    category: null,
    gps: null,
    location: null,
    address: null,
    description: '',
    problemId: undefined,
    answers: {},
    anonymous: false,
  });
  // Aba de zona escolhida pelo cidadão; `null` até ele tocar numa (abre na do tipo ou na urbana).
  const [zone, setZone] = useState<Zone | null>(null);
  const [locationPhase, setLocationPhase] = useState<LocationPhase>('locating');
  // Ponto cuja busca de endereço já terminou (com ou sem endereço).
  const [addressLookedUp, setAddressLookedUp] = useState<GeoPoint | null>(null);
  const [categories, setCategories] = useState<CategoriesState>({ phase: 'loading' });
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [noteOpen, setNoteOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [similar, setSimilar] = useState<SimilarOccurrence | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  // Saída da tela já decidida: libera o "Fechar" sem confirmação e navega no efeito.
  const [exit, setExit] = useState<(() => void) | null>(null);
  const pendingRemoval = useRef<Parameters<typeof navigation.dispatch>[0] | null>(null);
  const photoScroll = useRef<ScrollViewInstance>(null);
  const formScroll = useRef<ScrollViewInstance>(null);
  // No lugar do KeyboardAvoidingView: no Android com edge-to-edge a janela não encolhe com o
  // teclado, e o formulário ficava atrás dele (mesmo padrão do FormLayout).
  const keyboardHeight = useKeyboardHeight();

  const dirty = hasDraftData(draft);

  usePreventRemove(dirty && exit === null, ({ data }) => {
    pendingRemoval.current = data.action;
    setConfirmDiscard(true);
  });

  useEffect(() => {
    exit?.();
  }, [exit]);

  const leave = useCallback((go: () => void) => setExit(() => go), []);

  const goNotServed = useCallback(
    (municipality: OutboxMunicipality | null) => {
      setCameraOpen(false);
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

  /** Tipos da prefeitura do ponto; sem rede (ou sem resposta), os da última prefeitura. */
  const loadCategories = useCallback(
    async (point: GeoPoint | null) => {
      const db = await openAppDatabase();
      const cache = new PlaceCache(db);
      if (point && (await isOnline())) {
        let locate: LocateResponse | null = null;
        try {
          locate = await sessionApi.locate(point);
        } catch {
          locate = null;
        }
        if (locate?.status === 'not_served') {
          goNotServed(locate.municipality);
          return;
        }
        if (locate?.status === 'served') {
          setCategories({ phase: 'ready', list: locate.categories });
          await cache.save(placeFromLocate(locate, Date.now())).catch(() => undefined);
          return;
        }
      }
      const cached = await cache.load().catch(() => null);
      setCategories(cached ? { phase: 'ready', list: cached.categories } : { phase: 'missing' });
    },
    [goNotServed],
  );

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
    void addressFor(point).then((address) => {
      setDraft((d) => (d.location === point ? { ...d, address } : d));
      setAddressLookedUp(point);
    });
    await loadCategories(point);
  }, [loadCategories]);

  // Abertura: sem permissão de localização, vai para a tela que pede; com ela, abre a câmera
  // e lê o local ao mesmo tempo.
  useEffect(() => {
    let active = true;
    void (async () => {
      const permission = await Location.getForegroundPermissionsAsync();
      if (!active) return;
      if (!permission.granted) {
        leave(() => router.replace(PERMISSION_ROUTE as Href));
        return;
      }
      setCameraOpen(true);
      await locate();
    })();
    return () => {
      active = false;
    };
  }, [leave, locate]);

  // Volta da folha de solicitação parecida (iOS) com a escolha; fechada sem escolha, nada muda.
  // A escolha usa a versão mais recente do envio (o rascunho pode ter mudado).
  const chooseSimilarRef = useRef<(chosen: SimilarOccurrence, support: boolean) => Promise<void>>(
    async () => undefined,
  );
  useFocusEffect(
    useCallback(() => {
      const result = takeSimilarAnswer();
      if (result && result.support !== null)
        void chooseSimilarRef.current(result.similar, result.support);
    }, []),
  );

  // Volta do mapa com o ponto ajustado.
  useFocusEffect(
    useCallback(() => {
      const adjusted = takeAdjustedLocation();
      if (!adjusted) return;
      setDraft((d) => ({ ...d, location: adjusted, address: null }));
      void addressFor(adjusted).then((address) => {
        setDraft((d) => (d.location === adjusted ? { ...d, address } : d));
        setAddressLookedUp(adjusted);
      });
    }, []),
  );

  const addPhoto = async (uri: string) => {
    setCameraOpen(false);
    let kept: string;
    try {
      kept = await keepDraftPhoto(uri);
    } catch (e) {
      console.warn('Falha ao guardar a foto', e);
      setError('Não foi possível guardar a foto. Tente de novo.');
      return;
    }
    setDraft((d) => {
      const photos = [...d.photos, kept].slice(0, photoLimit(d.category));
      setPhotoIndex(photos.length - 1);
      return { ...d, photos };
    });
  };

  // As fotos de rascunho de uma tela anterior não servem mais; ao sair, as desta também não.
  useEffect(() => {
    clearDraftPhotos();
    return clearDraftPhotos;
  }, []);

  // A observação é o último campo: com o teclado aberto, rola até ela para não ficar escondida.
  useEffect(() => {
    if (noteOpen && keyboardHeight > 0) formScroll.current?.scrollToEnd({ animated: true });
  }, [noteOpen, keyboardHeight]);

  // Mostra a foto nova (ou a anterior, depois de remover).
  useEffect(() => {
    photoScroll.current?.scrollTo({ x: photoIndex * photoWidth, animated: false });
  }, [photoIndex, photoWidth]);

  const removePhoto = () => {
    const photos = draft.photos.filter((_, i) => i !== photoIndex);
    setDraft((d) => ({ ...d, photos }));
    setPhotoIndex(Math.max(0, Math.min(photoIndex, photos.length - 1)));
  };

  const close = () => {
    if (dirty) setConfirmDiscard(true);
    else router.back();
  };

  const discard = () => {
    setConfirmDiscard(false);
    const action = pendingRemoval.current;
    pendingRemoval.current = null;
    leave(() => (action ? navigation.dispatch(action) : router.back()));
  };

  /** Guarda na fila e, com rede e o local conferido, envia na hora. */
  const send = async (
    current: NewRequestDraft,
    flow: 'submit' | 'queue',
    online: boolean,
    occurrenceId?: string,
  ) => {
    const payload = buildCreateInput(current, reportTime(), {
      clientActionId: randomUUID(),
      ...(occurrenceId ? { occurrenceId } : {}),
    });
    const userId = me?.id ?? (await secureStore.getItem(OUTBOX_OWNER_KEY)) ?? '';
    const mode = sendMode(flow, online);
    const { outcome } = await submitCreateRequest({
      userId,
      payload,
      photoUris: current.photos,
      online: mode.online,
      sendNow: mode.sendNow,
    });
    // Com rede, mas sem a resposta do `locate`: a fila tenta já, sem esperar o app voltar.
    if (mode.syncAfter) void syncOutbox();
    if (!outcome || outcome.kind === 'retry') {
      // Na fila: a tela 4 mostra o item no topo, "Aguardando internet".
      leave(() => router.dismissTo(HOME_ROUTE as Href));
      return;
    }
    if (outcome.kind === 'sent' && outcome.result) {
      // `nova=1`: o detalhe abre confirmando o envio, em vez de começar pelo "Cancelar".
      const href = `${requestHref(outcome.result.requestId)}?nova=1` as Href;
      leave(() => router.replace(href));
      return;
    }
    if (outcome.kind === 'rejected' && outcome.rejection.code === 'municipality_not_served') {
      goNotServed(outcome.rejection.municipality ?? null);
      return;
    }
    const code = outcome.kind === 'rejected' ? outcome.rejection.code : null;
    if (code === 'problem_required') {
      // A API exige o que esta versão do app não manda.
      setError(APP_OUTDATED);
      return;
    }
    if (code && (FORM_REFUSALS.includes(code) || code === 'activity_link_only')) {
      // O formulário ou os problemas mudaram desde que a tela abriu: recarrega e o cidadão confere,
      // com as respostas que ainda valem.
      const refreshed = await refreshForm(current);
      setError(
        refreshed === 'category_unavailable'
          ? CATEGORY_UNAVAILABLE
          : refreshed === 'failed'
            ? SEND_ERROR
            : FORM_CHANGED,
      );
      return;
    }
    setError(code === 'category_unavailable' ? CATEGORY_UNAVAILABLE : SEND_ERROR);
  };

  /** A grade passa a ser a da prefeitura que o `locate` achou (e fica guardada para sem rede). */
  const showServed = (served: Extract<LocateResponse, { status: 'served' }>) => {
    setCategories({ phase: 'ready', list: served.categories });
    void openAppDatabase()
      .then((db) => new PlaceCache(db).save(placeFromLocate(served, Date.now())))
      .catch(() => undefined);
  };

  /** Põe no rascunho o tipo como a prefeitura o descreve agora, com o que ainda vale. */
  const applyChecked = (next: NewRequestDraft) =>
    setDraft((d) => ({
      ...d,
      category: next.category,
      problemId: next.problemId,
      answers: next.answers,
      anonymous: next.anonymous,
    }));

  /**
   * Recarrega os tipos do ponto e põe no rascunho o formulário de agora, com as respostas que
   * ainda valem. `failed`: não deu para recarregar (sem resposta ou fora de prefeitura).
   */
  const refreshForm = async (
    current: NewRequestDraft,
  ): Promise<ReturnType<typeof checkAfterLocate>['kind'] | 'failed'> => {
    if (!current.location) return 'failed';
    const located = await sessionApi.locate(current.location).catch(() => null);
    if (located?.status !== 'served') return 'failed';
    showServed(located);
    const checked = checkAfterLocate(current, located.categories);
    applyChecked(checked.draft);
    return checked.kind;
  };

  const submit = async () => {
    if (!canSubmit(draft) || sending || !draft.location || !draft.category) return;
    setSending(true);
    setError(null);
    try {
      const online = await isOnline();
      let located: LocateResponse | null = null;
      let found: SimilarOccurrence[] = [];
      let current = draft;
      if (online) {
        try {
          located = await sessionApi.locate(draft.location);
          if (located.status === 'served') {
            // A grade pode ter vindo da última prefeitura guardada: passa a ser a desta, com o
            // tipo e o formulário como ela os descreve agora.
            showServed(located);
            const checked = checkAfterLocate(draft, located.categories);
            current = checked.draft;
            applyChecked(current);
            if (checked.kind !== 'ok') {
              setError(checked.kind === 'form_changed' ? FORM_CHANGED : CATEGORY_UNAVAILABLE);
              return;
            }
            found = await sessionApi
              .similar({ ...draft.location, categoryId: draft.category.id })
              .catch(() => []);
          }
        } catch {
          // Sem resposta da API: o relato vai para a fila.
          located = null;
        }
      }
      const flow = decideFlow(online, located, found);
      if (flow === 'not_served' && located?.status === 'not_served') {
        goNotServed(located.municipality);
      } else if (flow === 'pick_similar') {
        // Com o aviso aberto, nada é enviado até a escolha.
        const closest = closestSimilar(found);
        if (closest && Platform.OS === 'ios') {
          offerSimilar(closest);
          router.push(SIMILAR_ROUTE as Href);
        } else {
          setSimilar(closest);
        }
      } else {
        await send(current, flow === 'submit' ? 'submit' : 'queue', online);
      }
    } catch (e) {
      console.warn('Falha ao registrar a solicitação', e);
      setError(SEND_ERROR);
    } finally {
      setSending(false);
    }
  };

  const chooseSimilar = async (chosen: SimilarOccurrence, support: boolean) => {
    setSending(true);
    setError(null);
    try {
      await send(draft, 'submit', true, support ? chosen.occurrenceId : undefined);
    } catch (e) {
      console.warn('Falha ao registrar a solicitação', e);
      setError(SEND_ERROR);
    } finally {
      setSending(false);
    }
  };

  useEffect(() => {
    chooseSimilarRef.current = chooseSimilar;
  });

  const openAdjust = () => {
    if (!draft.gps || !draft.location) return;
    router.push({
      pathname: ADJUST_ROUTE,
      params: {
        gpsLat: String(draft.gps.lat),
        gpsLng: String(draft.gps.lng),
        lat: String(draft.location.lat),
        lng: String(draft.location.lng),
      },
    } as Href);
  };

  const locationText =
    locationPhase === 'locating'
      ? 'Buscando sua localização…'
      : locationPhase === 'unavailable' || !draft.location
        ? // O local vem do GPS (o ponto fica a até 200 m dele): diz o que fazer, não só que falhou.
          'Não encontramos sua localização. Ligue a localização do aparelho ou vá para céu aberto.'
        : draftPlaceText(draft.address, addressLookedUp === draft.location);

  // O fim da busca do local é lido (no iOS por anúncio; no Android pela região viva do texto):
  // sem isso, o GPS falhava em silêncio e o envio ficava desativado sem explicação (A4).
  useAnnounce(locationPhase === 'locating' ? null : locationText);
  // Fonte grande: a pílula do local sai de cima da foto, onde o endereço era cortado (A7).
  const pillBelow = fontScale >= LARGE_FONT_SCALE;
  const locationPill = (
    <View
      style={[styles.locationPill, pillBelow ? styles.locationPillBelow : styles.locationPillOver]}
    >
      <MapPin size={20} color={colors.primary} />
      <Text
        style={[styles.locationText, pillBelow && styles.locationTextBelow]}
        accessibilityLiveRegion="polite"
        // Com fonte grande a pílula fica fora da foto e mostra o endereço inteiro (A7).
        numberOfLines={pillBelow ? undefined : locationPhase === 'unavailable' ? 4 : 2}
      >
        {locationText}
      </Text>
      {locationPhase === 'locating' ? (
        <ActivityIndicator size="small" color={colors.primary} />
      ) : locationPhase === 'unavailable' ? (
        <Pressable
          onPress={() => void locate()}
          accessibilityRole="button"
          hitSlop={4}
          style={[styles.adjust, pillBelow && styles.adjustBelow]}
        >
          <Text style={styles.adjustText}>Tentar de novo</Text>
        </Pressable>
      ) : (
        <Pressable
          onPress={openAdjust}
          accessibilityRole="button"
          accessibilityLabel="Ajustar local"
          hitSlop={4}
          style={[styles.adjust, pillBelow && styles.adjustBelow]}
        >
          <Text style={styles.adjustText}>Ajustar</Text>
        </Pressable>
      )}
    </View>
  );

  const chosen = draft.category;
  const linkOnly = isLinkOnly(chosen);
  const errors = chosen ? draftErrors(draft) : [];
  const maxPhotos = photoLimit(chosen);
  const photosHidden = chosen?.form.photos.mode === 'hidden';
  const photosOptional = chosen?.form.photos.mode === 'optional';
  const photoError = errors.find((e) => e.field === 'photos');
  const photoNotice =
    linkOnly || !photoError
      ? null
      : photoError.code === 'not_allowed'
        ? 'Este tipo de solicitação não usa foto. Remova as fotos para enviar.'
        : photoError.code === 'too_many'
          ? `Este tipo de solicitação aceita até ${maxPhotos} ${maxPhotos === 1 ? 'foto' : 'fotos'}. Remova as demais para enviar.`
          : null;
  const noteVisible = !chosen || descriptionVisible(chosen.form, draft.problemId);
  const noteRequired = !!chosen && descriptionRequired(chosen.form, draft.problemId);

  const allCategories = categories.phase === 'ready' ? categories.list : [];
  const tabs = zoneTabs(allCategories);
  const currentZone = tabs ? (zone ?? initialZone(tabs, draft.category)) : null;
  const categoryList = categoriesInZone(allCategories, currentZone);
  const rows: Category[][] = [];
  // Fonte do sistema grande: 2 colunas, para "Lixo e entulho" não quebrar em três linhas.
  const columns = fontScale >= LARGE_FONT_SCALE ? 2 : 3;
  for (let i = 0; i < categoryList.length; i += columns) {
    rows.push(categoryList.slice(i, i + columns));
  }

  return (
    <Screen>
      <ScreenHeader title="Nova solicitação" nav="close" onClose={close} />
      <View style={[styles.flex, { paddingBottom: keyboardHeight }]}>
        <ScrollView
          ref={formScroll}
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* 1. Foto, com as fotos, o contador e o local por cima. */}
          <View style={[styles.photo, { width: photoWidth }]}>
            {draft.photos.length > 0 ? (
              // Uma peça só para o leitor de tela: diz qual foto está à vista e troca com o gesto
              // de ajuste (deslizar para cima ou para baixo), sem depender do gesto de paginação.
              <View
                accessible
                accessibilityRole="adjustable"
                accessibilityLabel={`Foto ${photoIndex + 1} de ${draft.photos.length}`}
                accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
                onAccessibilityAction={(e) => {
                  const step = e.nativeEvent.actionName === 'increment' ? 1 : -1;
                  setPhotoIndex((i) => Math.max(0, Math.min(i + step, draft.photos.length - 1)));
                }}
              >
                <ScrollView
                  ref={photoScroll}
                  horizontal
                  pagingEnabled
                  showsHorizontalScrollIndicator={false}
                  onMomentumScrollEnd={(e) =>
                    setPhotoIndex(Math.round(e.nativeEvent.contentOffset.x / photoWidth))
                  }
                >
                  {draft.photos.map((uri) => (
                    <Image
                      key={uri}
                      source={{ uri }}
                      style={{ width: photoWidth, height: PHOTO_HEIGHT }}
                      resizeMode="cover"
                    />
                  ))}
                </ScrollView>
              </View>
            ) : (
              <View style={styles.photoEmpty}>
                {photosHidden ? (
                  <Text style={styles.photoNote}>Este tipo de solicitação não usa foto.</Text>
                ) : (
                  <SecondaryButton
                    label={photosOptional ? 'Adicionar foto (opcional)' : 'Adicionar foto'}
                    icon={Plus}
                    size="medium"
                    onPress={() => setCameraOpen(true)}
                  />
                )}
              </View>
            )}
            <Svg width={photoWidth} height={120} style={styles.gradient} pointerEvents="none">
              <Defs>
                <LinearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
                  <Stop offset="0" stopColor="#0F172A" stopOpacity="0" />
                  <Stop offset="1" stopColor="#0F172A" stopOpacity="0.85" />
                </LinearGradient>
              </Defs>
              <Rect width={photoWidth} height={120} fill="url(#fade)" />
            </Svg>

            {draft.photos.length > 0 ? (
              <View style={styles.photoTop}>
                <View style={styles.photosPill}>
                  <Text style={styles.photosCount}>
                    {draft.photos.length} de {maxPhotos}
                  </Text>
                  {draft.photos.length < maxPhotos ? (
                    <Pressable
                      onPress={() => setCameraOpen(true)}
                      accessibilityRole="button"
                      accessibilityLabel="Adicionar foto"
                      // 36 visível dentro da pílula de 44: a área de toque chega a 48.
                      hitSlop={6}
                      style={styles.addPhoto}
                    >
                      <Plus size={20} color={colors.primaryFill} />
                    </Pressable>
                  ) : null}
                </View>
                <Pressable
                  onPress={removePhoto}
                  accessibilityRole="button"
                  accessibilityLabel={`Remover foto ${photoIndex + 1} de ${draft.photos.length}`}
                  // 44 visível: a área de toque chega a 48.
                  hitSlop={2}
                  style={styles.removePhoto}
                >
                  <Trash2 size={18} color={colors.onPrimary} />
                </Pressable>
              </View>
            ) : null}

            {pillBelow ? null : locationPill}
          </View>
          {pillBelow ? locationPill : null}
          {photoNotice ? <LiveText style={styles.fieldError}>{photoNotice}</LiveText> : null}

          {/* 2. Tipo de solicitação. */}
          <View style={styles.section}>
            <FieldLabel label="Tipo de solicitação" requirement="required" section />
            {categories.phase === 'loading' ? (
              <ActivityIndicator color={colors.primary} accessibilityLabel="Carregando" />
            ) : categories.phase === 'missing' ? (
              <Text style={styles.notice}>
                {/* Sem local, a prefeitura (e os tipos dela) não é conhecida: não é a internet (M02). */}
                {locationPhase === 'unavailable'
                  ? 'Os tipos de solicitação aparecem quando sua localização for encontrada.'
                  : 'Conecte-se à internet para carregar os tipos de solicitação.'}
              </Text>
            ) : (
              <>
                {/* Abas de zona só quando se aplicam (RF-29). */}
                {tabs && currentZone ? (
                  <ZoneTabs tabs={tabs} value={currentZone} onChange={setZone} />
                ) : null}
                <View
                  style={styles.grid}
                  accessibilityRole="radiogroup"
                  accessibilityLabel="Tipo de solicitação"
                >
                  {rows.map((row) => (
                    <View key={row[0]!.id} style={styles.gridRow}>
                      {row.map((c) => (
                        <CategoryOption
                          key={c.id}
                          name={c.name}
                          icon={c.icon}
                          group={c.iconGroup}
                          selected={draft.category?.id === c.id}
                          onPress={() => {
                            // Trocar de tipo troca o formulário: só fica o que ainda vale.
                            setDraft((d) => chooseCategory(d, c));
                            // Escolheu de novo depois do tipo indisponível: o aviso sai.
                            setError((e) => (e === CATEGORY_UNAVAILABLE ? null : e));
                          }}
                        />
                      ))}
                      {Array.from({ length: columns - row.length }, (_, i) => (
                        <View key={`empty-${i}`} style={styles.flex} />
                      ))}
                    </View>
                  ))}
                </View>
              </>
            )}
          </View>

          {chosen && linkOnly ? (
            // 2b. Atividade "só link": o serviço é feito no site da prefeitura, sem envio.
            <View style={styles.section}>
              <Text style={styles.notice}>
                Este serviço é feito no site da prefeitura. Toque para abrir no navegador.
              </Text>
              <LinkButtons category={chosen} />
            </View>
          ) : null}

          {chosen && !linkOnly ? (
            <>
              {/* 2b. Problema (RF-30) e campos do formulário da atividade (RF-31). */}
              <ProblemSelect
                category={chosen}
                value={draft.problemId}
                onChange={(problemId) => {
                  setDraft((d) => ({ ...d, problemId }));
                  setError((e) => (e === FORM_CHANGED ? null : e));
                }}
              />
              <FormFields
                category={chosen}
                answers={draft.answers}
                errors={errors}
                onChange={(fieldId, value) => {
                  setDraft((d) => ({ ...d, answers: { ...d.answers, [fieldId]: value } }));
                  setError((e) => (e === FORM_CHANGED ? null : e));
                }}
              />
            </>
          ) : null}

          {/* 3. Observação: conforme o formulário, e obrigatória com "Outro" (RF-19). */}
          {linkOnly || !noteVisible ? null : noteOpen || noteRequired ? (
            <TextField
              label="Observação"
              requirement={noteRequired ? 'required' : 'optional'}
              help={
                draft.problemId === PROBLEM_OTHER
                  ? 'Com "Outro", conte qual é o problema.'
                  : undefined
              }
              multiline
              autoFocus={noteOpen}
              maxLength={MAX_DESCRIPTION_LENGTH}
              value={draft.description}
              onChangeText={(description) => setDraft((d) => ({ ...d, description }))}
            />
          ) : (
            <Pressable
              onPress={() => setNoteOpen(true)}
              accessibilityRole="button"
              accessibilityLabel="Adicionar observação, opcional"
              style={({ pressed }) => [styles.noteRow, pressed && styles.noteRowPressed]}
            >
              <MessageSquarePlus size={22} color={colors.primary} />
              <Text style={styles.noteText}>Adicionar observação</Text>
              <Text style={styles.optional}>opcional</Text>
            </Pressable>
          )}

          {/* 4. Anonimato (RF-32), junto do envio, quando o formulário permite. */}
          {chosen && !linkOnly && chosen.form.allowAnonymous ? (
            <View style={styles.anonymous}>
              <Checkbox
                checked={draft.anonymous}
                onChange={(anonymous) => setDraft((d) => ({ ...d, anonymous }))}
                label="Solicitar anonimato"
              />
              <Text style={styles.anonymousHelp}>
                A prefeitura e a equipe não verão seu nome, CPF nem contato. A solicitação continua
                no seu histórico.
              </Text>
            </View>
          ) : null}
        </ScrollView>

        {linkOnly ? null : (
          <Footer>
            {error ? <LiveText style={styles.error}>{error}</LiveText> : null}
            <PrimaryButton
              label="Enviar solicitação"
              icon={Send}
              onPress={() => void submit()}
              disabled={!canSubmit(draft)}
              accessibilityHint={missingForSubmit(draft) ?? undefined}
              loading={sending}
            />
            <View style={styles.offline}>
              <WifiOff size={16} color={colors.textSecondary} />
              <Text style={styles.offlineText}>Sem internet? Enviamos assim que conectar.</Text>
            </View>
          </Footer>
        )}
      </View>

      <PhotoCapture
        visible={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCaptured={(photo) => void addPhoto(photo.uri)}
      />

      {/* 5b · Já existe uma solicitação aqui perto (Android; no iOS é a folha da rota). */}
      <BottomSheet visible={similar !== null} onClose={() => setSimilar(null)}>
        {similar ? (
          <SimilarPrompt
            similar={similar}
            onChoose={(support) => {
              setSimilar(null);
              void chooseSimilar(similar, support);
            }}
          />
        ) : null}
      </BottomSheet>

      <ConfirmDialog
        visible={confirmDiscard}
        title="Descartar esta solicitação?"
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        destructive
        onConfirm={discard}
        onCancel={() => {
          pendingRemoval.current = null;
          setConfirmDiscard(false);
        }}
      />
    </Screen>
  );
}

const PHOTO_HEIGHT = 230;

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  content: { paddingTop: 8, paddingHorizontal: space.gutter, paddingBottom: 24, gap: 24 },
  photo: {
    height: PHOTO_HEIGHT,
    borderRadius: 24,
    overflow: 'hidden',
    backgroundColor: colors.galleryText,
  },
  photoEmpty: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 56 },
  gradient: { position: 'absolute', left: 0, bottom: 0 },
  photoTop: {
    position: 'absolute',
    top: 12,
    left: 12,
    right: 12,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  photosPill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    minHeight: 44,
    borderRadius: 22,
    backgroundColor: colors.photoOverlay,
    paddingLeft: 14,
    paddingRight: 6,
  },
  photosCount: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.onPrimary },
  // Branco nos dois temas: fica sobre a pílula escura da foto.
  addPhoto: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.onPrimary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  removePhoto: {
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: colors.photoOverlay,
    alignItems: 'center',
    justifyContent: 'center',
  },
  locationPill: {
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: colors.glass,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
  },
  locationPillOver: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  // Fonte grande: o botão desce para a linha de baixo, e o texto usa a largura toda (A7).
  locationPillBelow: {
    marginTop: -12,
    backgroundColor: colors.surface,
    paddingVertical: 8,
    paddingRight: 8,
    flexWrap: 'wrap',
    borderRadius: 16,
  },
  locationTextBelow: { flexBasis: '80%', flexGrow: 1 },
  // Alinhado com o texto: o ícone (20) mais o espaço (8).
  adjustBelow: { marginLeft: 28 },
  locationText: {
    flex: 1,
    fontFamily: fonts.bodySemibold,
    fontSize: 15,
    color: colors.textPrimary,
  },
  adjust: {
    minHeight: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  adjustText: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.primary },
  section: { gap: 12 },
  photoNote: {
    fontFamily: fonts.bodySemibold,
    fontSize: 16,
    color: colors.onPrimary,
    textAlign: 'center',
    paddingHorizontal: 24,
  },
  fieldError: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.danger },
  anonymous: { gap: 4 },
  anonymousHelp: {
    fontFamily: fonts.body,
    fontSize: 15,
    lineHeight: 20,
    color: colors.textSecondary,
    paddingLeft: 36,
  },
  grid: { gap: 12 },
  gridRow: { flexDirection: 'row', gap: 12 },
  notice: { fontFamily: fonts.body, fontSize: 16, color: colors.textSecondary },
  noteRow: {
    minHeight: 56,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
  },
  noteRowPressed: { backgroundColor: colors.bg },
  noteText: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.textPrimary },
  optional: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
  error: {
    fontFamily: fonts.bodySemibold,
    fontSize: 15,
    color: colors.danger,
    textAlign: 'center',
  },
  offline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6 },
  offlineText: {
    fontFamily: fonts.body,
    fontSize: 14,
    color: colors.textSecondary,
    flexShrink: 1,
  },
}));
