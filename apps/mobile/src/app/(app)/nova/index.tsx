import type { CategoryOption as Category } from '@alocidadao/shared';
import { router, useFocusEffect, type Href } from 'expo-router';
import { useCallback, useMemo, useRef } from 'react';
import { ActivityIndicator, ScrollView, Text, View } from 'react-native';
import { locationPillText } from '../../../citizen/new-request';
import {
  useDiscardGuard,
  useNewRequestActions,
  useNewRequestState,
} from '../../../citizen/use-new-request';
import { categoriesInZone, initialZone, zoneTabs } from '../../../citizen/zones';
import { ActivityGrid } from '../../../ui/ActivityGrid';
import { LocationPill } from '../../../ui/LocationPill';
import { ScreenHeader } from '../../../ui/ScreenHeader';
import { Screen } from '../../../ui/Screen';
import { fonts, makeStyles, space, useColors } from '../../../ui/theme';
import { useAnnounce } from '../../../ui/use-announce';
import { LARGE_FONT_SCALE, useFontScale } from '../../../ui/use-font-scale';
import { LiveText } from '../../../ui/LiveText';
import { ZoneTabs } from '../../../ui/ZoneTabs';

const REGISTER_ROUTE = '/(app)/nova/registro';

/**
 * Tela 5 · Nova solicitação, passo 1: o cidadão escolhe a atividade antes de qualquer outra coisa.
 * A base da pilha `nova/`: fechar daqui, com rascunho, pede confirmação.
 */
export default function EscolherAtividade() {
  const styles = useStyles();
  const colors = useColors();
  const fontScale = useFontScale();
  const { draft, locationPhase, addressLookedUp, categories, zone, notice } = useNewRequestState();
  const { chooseActivity, setZone, setNotice, retryLocate, close } = useNewRequestActions();
  useDiscardGuard();

  // Um toque duplo na grade empilharia dois formulários: só o primeiro abre, até a lista voltar.
  const opening = useRef(false);
  useFocusEffect(
    useCallback(() => {
      opening.current = false;
    }, []),
  );
  const choose = useCallback(
    (category: Category) => {
      if (opening.current) return;
      opening.current = true;
      // Trocar de atividade troca o formulário: só fica o que ainda vale (RF-11).
      chooseActivity(category);
      setNotice(null);
      router.push(REGISTER_ROUTE as Href);
    },
    [chooseActivity, setNotice],
  );

  const locationText = locationPillText(locationPhase, draft, addressLookedUp);
  // O fim da busca do local é lido (no iOS por anúncio; no Android pela região viva do texto):
  // sem isso, o GPS falhava em silêncio (A4).
  useAnnounce(locationPhase === 'locating' ? null : locationText);

  const all = useMemo(() => (categories.phase === 'ready' ? categories.list : []), [categories]);
  const tabs = useMemo(() => zoneTabs(all), [all]);
  const currentZone = tabs ? (zone ?? initialZone(tabs, draft.category)) : null;
  // Memorizada: o formulário (passo 2) muda o rascunho a cada letra, e a grade não deve renderizar.
  const list = useMemo(() => categoriesInZone(all, currentZone), [all, currentZone]);
  const columns = fontScale >= LARGE_FONT_SCALE ? 2 : 3;

  return (
    <Screen>
      <ScreenHeader title="Nova solicitação" nav="close" onClose={close} />
      <ScrollView style={styles.flex} contentContainerStyle={styles.content}>
        <LocationPill
          phase={locationPhase}
          text={locationText}
          onRetry={() => void retryLocate()}
          variant="inline"
        />
        <Text style={styles.title} accessibilityRole="header">
          O que você quer relatar?
        </Text>
        {notice ? <LiveText style={styles.warning}>{notice}</LiveText> : null}
        {categories.phase === 'loading' ? (
          <ActivityIndicator color={colors.primary} accessibilityLabel="Carregando" />
        ) : categories.phase === 'missing' ? (
          <Text style={styles.notice}>
            {/* Sem local, a prefeitura (e as atividades dela) não é conhecida: não é a internet (M02). */}
            {locationPhase === 'unavailable'
              ? 'Os tipos de solicitação aparecem quando sua localização for encontrada.'
              : 'Conecte-se à internet para carregar os tipos de solicitação.'}
          </Text>
        ) : (
          <View style={styles.section}>
            {/* Abas de zona só quando se aplicam (RF-29). */}
            {tabs && currentZone ? (
              <ZoneTabs tabs={tabs} value={currentZone} onChange={setZone} />
            ) : null}
            <ActivityGrid
              categories={list}
              columns={columns}
              selectedId={draft.category?.id ?? null}
              onChoose={choose}
            />
          </View>
        )}
      </ScrollView>
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  content: { paddingTop: 8, paddingHorizontal: space.gutter, paddingBottom: 32, gap: 20 },
  title: { fontFamily: fonts.heading, fontSize: 24, color: colors.textPrimary },
  section: { gap: 12 },
  notice: { fontFamily: fonts.body, fontSize: 16, color: colors.textSecondary },
  warning: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.danger },
}));
