import { NotificationPrompt } from '../../../../ui/NotificationPrompt';
import { router, type Href } from 'expo-router';
import { Clock, List, Map as MapIcon } from 'lucide-react-native';
import { memo, useState } from 'react';
import { ActivityIndicator, FlatList, RefreshControl, Text, View } from 'react-native';
import type { AgentListEntry } from '../../../../agent/agent-view';
import { runNoticeAction } from '../../../../agent/notice-actions';
import { useAgentWorkOrders } from '../../../../agent/use-agent-work-orders';
import { useSession } from '../../../../auth/use-session';
import { SecondaryButton } from '../../../../ui/Button';
import { ModePill } from '../../../../ui/ModePill';
import { OfflineBanner } from '../../../../ui/agent/OfflineBanner';
import { QueueNotice } from '../../../../ui/agent/QueueNotice';
import { ChoiceBar, type Choice } from '../../../../ui/ChoiceBar';
import { RouteBlock } from '../../../../ui/agent/RouteBlock';
import { WorkOrderCard } from '../../../../ui/agent/WorkOrderCard';
import { WorkOrderMap } from '../../../../ui/agent/WorkOrderMap';
import { Screen } from '../../../../ui/Screen';
import { fonts, space, makeStyles, useColors } from '../../../../ui/theme';

type DisplayMode = 'list' | 'map';

const SEGMENTS: readonly Choice<DisplayMode>[] = [
  { key: 'list', label: 'Lista', icon: List },
  { key: 'map', label: 'Mapa', icon: MapIcon },
];

const openWorkOrder = (id: string) => router.push(`/(app)/agente/atividade/${id}` as Href);

/**
 * Uma linha da lista, memorizada: a fila e a atualização mudam o estado da tela várias vezes por
 * passada, e sem isso todos os cartões eram desenhados de novo a cada vez (P6).
 */
const EntryRow = memo(function EntryRow({ entry }: { entry: AgentListEntry }) {
  return entry.kind === 'route' ? (
    <RouteBlock route={entry.route} onOpen={openWorkOrder} />
  ) : (
    <WorkOrderCard view={entry.view} onPress={() => openWorkOrder(entry.view.id)} />
  );
});

const renderEntry = ({ item }: { item: AgentListEntry }) => <EntryRow entry={item} />;

/** A1 · Minhas atividades: a tela inicial do modo agente, em lista ou mapa. */
export default function MinhasAtividades() {
  const styles = useStyles();
  const colors = useColors();
  const { setMode } = useSession();
  const { list, phase, refreshing, refresh, online, here, banner, team, stalled } =
    useAgentWorkOrders();
  const [view, setView] = useState<DisplayMode>('list');

  const notices =
    list.notices.length > 0 ? (
      <View style={styles.notices}>
        {list.notices.map((notice) => (
          <QueueNotice
            key={notice.itemId}
            notice={notice}
            variant="list"
            onAction={(action) => runNoticeAction(action, notice)}
          />
        ))}
      </View>
    ) : null;

  // Carregando, sem lista e vazia: os mesmos nos dois modos.
  const state =
    phase === 'loading' ? (
      <View style={styles.state}>
        <ActivityIndicator size="large" color={colors.primary} accessibilityLabel="Carregando" />
      </View>
    ) : phase === 'unavailable' ? (
      <View style={styles.state}>
        <Text style={styles.stateText}>Não foi possível carregar as atividades.</Text>
        <SecondaryButton label="Tentar de novo" onPress={() => void refresh()} size="medium" />
      </View>
    ) : list.items.length === 0 ? (
      <View style={styles.state}>
        <Text style={styles.stateTitle}>Nenhuma atividade agora</Text>
        <Text style={styles.stateText}>
          Quando o gestor atribuir uma atividade à sua equipe, ela aparece aqui.
        </Text>
      </View>
    ) : null;

  return (
    <Screen>
      {/* Uma faixa só: envios parados vale sobre "sem conexão" (já diz para procurar internet). */}
      {stalled ? (
        <OfflineBanner text={stalled} icon={Clock} />
      ) : banner ? (
        <OfflineBanner text={banner} />
      ) : null}
      <View style={styles.header}>
        <View style={styles.texts}>
          {team ? <Text style={styles.team}>{team}</Text> : null}
          <Text style={styles.title} accessibilityRole="header">
            Minhas atividades
          </Text>
        </View>
        <ModePill mode="agent" onPress={() => void setMode('citizen')} />
      </View>
      <View style={styles.segments}>
        <ChoiceBar
          kind="segmented"
          choices={SEGMENTS}
          value={view}
          onChange={setView}
          accessibilityLabel="Ver atividades em lista ou mapa"
        />
      </View>
      {view === 'list' ? (
        <FlatList
          data={phase === 'ready' ? list.entries : []}
          keyExtractor={(entry) => entry.key}
          ListHeaderComponent={
            <View style={styles.listHeader}>
              {notices}
              <NotificationPrompt mode="agent" />
              {phase === 'ready' && list.items.length > 0 ? (
                <Text style={styles.summary}>{list.summary}</Text>
              ) : null}
            </View>
          }
          ListEmptyComponent={state ?? undefined}
          contentContainerStyle={[styles.content, { paddingBottom: 20 }]}
          ItemSeparatorComponent={Separator}
          refreshControl={
            <RefreshControl
              refreshing={refreshing && phase === 'ready'}
              onRefresh={() => void refresh()}
              colors={[colors.primary]}
              tintColor={colors.primary}
            />
          }
          renderItem={renderEntry}
        />
      ) : (
        <View style={styles.mapMode}>
          {notices ? <View style={styles.mapNotices}>{notices}</View> : null}
          {state ?? (
            <WorkOrderMap
              items={list.items}
              here={here}
              online={online}
              bottomInset={0}
              onOpen={openWorkOrder}
            />
          )}
        </View>
      )}
    </Screen>
  );
}

function Separator() {
  const styles = useStyles();
  return <View style={styles.separator} />;
}

const useStyles = makeStyles((colors) => ({
  // Pencil: padding 14/20/8/20, textos à esquerda e pílula à direita.
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingTop: 14,
    paddingHorizontal: space.gutter,
    paddingBottom: 8,
  },
  texts: { flex: 1, gap: 2 },
  team: { fontFamily: fonts.body, fontSize: 15, color: colors.textSecondary },
  title: { fontFamily: fonts.heading, fontSize: 24, color: colors.textPrimary },
  // Conteúdo do Pencil: padding 8/20/20/20, gap 14.
  segments: { paddingTop: 8, paddingHorizontal: space.gutter, paddingBottom: 14 },
  content: { flexGrow: 1, paddingHorizontal: space.gutter },
  listHeader: { gap: 14, paddingBottom: 14 },
  summary: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
  separator: { height: 14 },
  mapMode: { flex: 1 },
  mapNotices: { paddingHorizontal: space.gutter, paddingBottom: 14 },
  notices: { gap: 10 },
  state: { paddingHorizontal: space.gutter, paddingTop: 32, gap: 8, alignItems: 'center' },
  stateTitle: {
    fontFamily: fonts.heading,
    fontSize: 18,
    color: colors.textPrimary,
    textAlign: 'center',
  },
  stateText: {
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.textSecondary,
    textAlign: 'center',
    marginBottom: 8,
  },
}));
