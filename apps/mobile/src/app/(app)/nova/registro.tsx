import {
  MAX_PHOTOS_PER_REQUEST,
  PROBLEM_OTHER,
  descriptionRequired,
  descriptionVisible,
  type CategoryOption as Category,
  type LocateResponse,
  type SimilarOccurrence,
} from '@alocidadao/shared';
import { randomUUID } from 'expo-crypto';
import { router, useFocusEffect, type Href } from 'expo-router';
import { MessageSquarePlus, Plus, Send, Trash2, WifiOff } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  AccessibilityInfo,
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
import { homeFor } from '../../../auth/app-mode';
import { OUTBOX_OWNER_KEY } from '../../../auth/login-flow';
import { sessionApi } from '../../../auth/native-session';
import { useSession } from '../../../auth/use-session';
import { takeAdjustedLocation } from '../../../citizen/adjust-channel';
import { offerSimilar, takeSimilarAnswer } from '../../../citizen/similar-channel';
import { SimilarPrompt } from '../../../components/SimilarPrompt';
import {
  MAX_DESCRIPTION_LENGTH,
  buildCreateInput,
  canSubmit,
  missingForSubmit,
  checkAfterLocate,
  closestSimilar,
  draftErrors,
  isLinkOnly,
  decideFlow,
  locationPillText,
  sendMode,
  type NewRequestDraft,
} from '../../../citizen/new-request';
import { useNewRequest } from '../../../citizen/use-new-request';
import { APP_OUTDATED, FORM_CHANGED } from '../../../citizen/form-answers';
import { requestHref } from '../../../citizen/requests-view';
import { PhotoCapture } from '../../../components/photo-capture';
import { isOnline } from '../../../lib/net-info';
import { secureStore } from '../../../lib/secure-store';
import { submitCreateRequest, syncOutbox } from '../../../offline/outbox-service';
import { keepDraftPhoto } from '../../../offline/sqlite-outbox-store';
import { BottomSheet } from '../../../ui/BottomSheet';
import { PrimaryButton, SecondaryButton } from '../../../ui/Button';
import { CategoryIcon } from '../../../ui/CategoryIcon';
import { LocationPill } from '../../../ui/LocationPill';
import { Checkbox } from '../../../ui/Checkbox';
import { Footer } from '../../../ui/Footer';
import { FormFields, LinkButtons } from '../../../ui/FormFields';
import { ProblemSelect } from '../../../ui/ProblemSelect';
import { ScreenHeader } from '../../../ui/ScreenHeader';
import { Screen } from '../../../ui/Screen';
import { TextField } from '../../../ui/TextField';
import { fonts, radius, space, makeStyles, useColors } from '../../../ui/theme';
import { LARGE_FONT_SCALE, useFontScale } from '../../../ui/use-font-scale';
import { useKeyboardHeight } from '../../../ui/use-keyboard-height';
import { LiveText } from '../../../ui/LiveText';

const ADJUST_ROUTE = '/(app)/ajustar-local';
const SIMILAR_ROUTE = '/(app)/solicitacao-parecida';
// Fluxo do cidadão: volta sempre à lista do cidadão.
const HOME_ROUTE = homeFor('citizen');

const SEND_ERROR = 'Não foi possível enviar a solicitação. Tente de novo.';
/** Espera a transição da pilha antes de mover o foco do leitor de tela para o título. */
const TITLE_FOCUS_DELAY = 500;
const CATEGORY_UNAVAILABLE = 'Este tipo de solicitação não está disponível nesta cidade.';
/** Recusas da abertura em que o formulário ou os problemas mudaram desde que a tela abriu. */
const FORM_REFUSALS: readonly string[] = [
  'form_changed',
  'form_invalid',
  'problem_invalid',
  'anonymous_not_allowed',
];

/**
 * Momento do relato, lido no envio. Fica no módulo porque o lint `react(purity)` confunde o
 * handler `send` com código de render e acusa o `new Date()` dentro dele.
 */
const reportTime = () => new Date();

/** Fotos que o tipo aceita; sem tipo (o rascunho ainda sem atividade), o máximo de sempre. */
function photoLimit(category: Category | null): number {
  return category ? Math.max(1, category.form.photos.max) : MAX_PHOTOS_PER_REQUEST;
}

/**
 * Tela 5 · Nova solicitação, passo 2: o formulário da atividade escolhida no passo 1, com a foto,
 * o envio e o painel 5b de relato parecido. A câmera só abre pelo "Adicionar foto".
 */
export default function RegistroSolicitacao() {
  const styles = useStyles();
  const colors = useColors();
  const { me } = useSession();
  const { width } = useWindowDimensions();
  const fontScale = useFontScale();
  const photoWidth = width - space.gutter * 2;

  const {
    draft,
    locationPhase,
    addressLookedUp,
    exiting,
    setDraft,
    retryLocate,
    setLocation,
    showServed,
    leave,
    goNotServed,
    setNotice,
  } = useNewRequest();
  const [cameraOpen, setCameraOpen] = useState(false);
  const [photoIndex, setPhotoIndex] = useState(0);
  const [noteOpen, setNoteOpen] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [similar, setSimilar] = useState<SimilarOccurrence | null>(null);
  const photoScroll = useRef<ScrollViewInstance>(null);
  const formScroll = useRef<ScrollViewInstance>(null);
  // No lugar do KeyboardAvoidingView: no Android com edge-to-edge a janela não encolhe com o
  // teclado, e o formulário ficava atrás dele (mesmo padrão do FormLayout).
  const keyboardHeight = useKeyboardHeight();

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
      setLocation(adjusted);
    }, [setLocation]),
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
      // Indisponível: a atividade sai do rascunho e o passo 1 avisa (o efeito abaixo volta).
      if (refreshed === 'category_unavailable') setNotice(CATEGORY_UNAVAILABLE);
      else setError(refreshed === 'failed' ? SEND_ERROR : FORM_CHANGED);
      return;
    }
    setError(code === 'category_unavailable' ? CATEGORY_UNAVAILABLE : SEND_ERROR);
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
            if (checked.kind === 'form_changed') {
              setError(FORM_CHANGED);
              return;
            }
            if (checked.kind === 'category_unavailable') {
              // A atividade sai do rascunho e o passo 1 avisa (o efeito abaixo volta).
              setNotice(CATEGORY_UNAVAILABLE);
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

  const locationText = locationPillText(locationPhase, draft, addressLookedUp);

  // Fonte grande: a pílula do local sai de cima da foto, onde o endereço era cortado (A7).
  const pillBelow = fontScale >= LARGE_FONT_SCALE;
  const locationPill = (
    <LocationPill
      phase={locationPhase}
      text={locationText}
      onRetry={() => void retryLocate()}
      onAdjust={openAdjust}
      variant={pillBelow ? 'below' : 'over'}
    />
  );

  const chosen = draft.category;
  // Ao entrar no passo 2, o leitor de tela vai para o título (a atividade), e não fica no
  // cabeçalho: a transição da pilha termina antes, daí a espera.
  const titleRef = useRef<ComponentRef<typeof Text>>(null);
  useEffect(() => {
    const timer = setTimeout(() => {
      if (titleRef.current) AccessibilityInfo.sendAccessibilityEvent(titleRef.current, 'focus');
    }, TITLE_FOCUS_DELAY);
    return () => clearTimeout(timer);
  }, []);
  // Sem atividade (indisponível no envio, ou a pilha recriada sem ela): volta à escolha, que
  // mostra o aviso. Voltar, e não substituir: um `replace` daqui empilharia outra escolha.
  useEffect(() => {
    if (!chosen) router.back();
  }, [chosen]);
  if (!chosen) return null;

  const linkOnly = isLinkOnly(chosen);
  const errors = draftErrors(draft);
  const maxPhotos = photoLimit(chosen);
  const photosHidden = chosen.form.photos.mode === 'hidden';
  const photosOptional = chosen.form.photos.mode === 'optional';
  const photoError = errors.find((e) => e.field === 'photos');
  const photoNotice =
    linkOnly || !photoError
      ? null
      : photoError.code === 'not_allowed'
        ? 'Este tipo de solicitação não usa foto. Remova as fotos para enviar.'
        : photoError.code === 'too_many'
          ? `Este tipo de solicitação aceita até ${maxPhotos} ${maxPhotos === 1 ? 'foto' : 'fotos'}. Remova as demais para enviar.`
          : null;
  const noteVisible = descriptionVisible(chosen.form, draft.problemId);
  const noteRequired = descriptionRequired(chosen.form, draft.problemId);

  return (
    <Screen>
      <ScreenHeader title="Nova solicitação" />
      <View style={[styles.flex, { paddingBottom: keyboardHeight }]}>
        <ScrollView
          ref={formScroll}
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          {/* 1. Atividade escolhida, com "Trocar" (volta ao passo 1 sem perder o rascunho). */}
          <View style={styles.activity}>
            <CategoryIcon icon={chosen.icon} group={chosen.iconGroup} />
            <Text ref={titleRef} style={styles.activityName} accessibilityRole="header">
              {chosen.name}
            </Text>
            <Pressable
              onPress={() => router.back()}
              accessibilityRole="button"
              accessibilityLabel={`Trocar atividade, atual: ${chosen.name}`}
              hitSlop={4}
              style={styles.change}
            >
              <Text style={styles.changeText}>Trocar</Text>
            </Pressable>
          </View>

          {/* 2. Foto, com as fotos, o contador e o local por cima. */}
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
                    // No rótulo, e não na dica: o leitor de tela pode estar com as dicas desligadas.
                    accessibilityLabel={
                      photosOptional
                        ? 'Adicionar foto, opcional'
                        : 'Adicionar foto, foto obrigatória'
                    }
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

          {linkOnly ? (
            // 2b. Atividade "só link": o serviço é feito no site da prefeitura, sem envio.
            <View style={styles.section}>
              <Text style={styles.notice}>
                Este serviço é feito no site da prefeitura. Toque para abrir no navegador.
              </Text>
              <LinkButtons category={chosen} />
            </View>
          ) : null}

          {!linkOnly ? (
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
          {linkOnly || !noteVisible ? null : noteOpen ||
            noteRequired ||
            draft.description !== '' ? (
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
          {!linkOnly && chosen.form.allowAnonymous ? (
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
        // Com a saída decidida (ex.: "não atende"), a câmera fecha antes de a tela sair.
        visible={cameraOpen && !exiting}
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
  section: { gap: 12 },
  activity: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  activityName: {
    flex: 1,
    fontFamily: fonts.bodySemibold,
    fontSize: 18,
    color: colors.textPrimary,
  },
  // 40 visível: com o hitSlop, a área de toque chega a 48.
  change: {
    minHeight: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changeText: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.primary },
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
