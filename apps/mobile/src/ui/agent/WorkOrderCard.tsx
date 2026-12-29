import { Navigation, Users } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { workOrderCardLabel } from '../../agent/agent-screen';
import type { AgentCardView } from '../../agent/agent-view';
import { CategoryIcon } from '../CategoryIcon';
import { fonts, radius, makeStyles, useColors } from '../theme';

export interface WorkOrderCardProps {
  view: AgentCardView;
  onPress: () => void;
  /** Lido antes do cartão (roteiro: "Parada 2, próxima", de `routeStopSpoken`). */
  labelPrefix?: string;
}

/**
 * Cartão de atividade da A1: atividade (+ selo "Nova"), problema, endereço (e a equipe, se o agente
 * tem mais de uma) e distância; embaixo o
 * selo de status (sem ícone), o chip de relatos e o tempo. A nova tem borda `primary` 2.
 */
export function WorkOrderCard({ view, onPress, labelPrefix }: WorkOrderCardProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={
        labelPrefix ? `${labelPrefix}, ${workOrderCardLabel(view)}` : workOrderCardLabel(view)
      }
      style={({ pressed }) => [
        styles.card,
        view.isNew ? styles.cardNew : styles.cardIdle,
        pressed && styles.pressed,
      ]}
    >
      <View style={styles.top}>
        <CategoryIcon icon={view.categoryIcon} group={view.categoryGroup} />
        <View style={styles.texts}>
          <View style={styles.titleRow}>
            <Text style={styles.type}>{view.categoryName}</Text>
            {view.isNew ? (
              <View style={styles.newBadge}>
                <Text style={styles.newText}>Nova</Text>
              </View>
            ) : null}
            {view.contested ? (
              <View style={styles.returnBadge}>
                <Text style={styles.returnText}>Retorno</Text>
              </View>
            ) : null}
          </View>
          {view.problemName ? <Text style={styles.problem}>{view.problemName}</Text> : null}
          {view.address ? <Text style={styles.address}>{view.address}</Text> : null}
          {view.teamName ? <Text style={styles.team}>Equipe {view.teamName}</Text> : null}
        </View>
        {view.distance ? (
          <View style={styles.distance}>
            <Navigation size={18} color={colors.primary} />
            <Text style={styles.distanceText}>{view.distance}</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.bottom}>
        <View style={[styles.badge, { backgroundColor: colors[view.badge.tone.bg] }]}>
          <Text style={[styles.badgeText, { color: colors[view.badge.tone.fg] }]}>
            {view.badge.label}
          </Text>
        </View>
        <View style={styles.reports}>
          <Users size={14} color={colors.textSecondary} />
          <Text style={styles.reportsText}>{view.reportsLabel}</Text>
        </View>
        <Text style={styles.time}>{view.timeLabel}</Text>
      </View>
      {view.offlineNote ? <Text style={styles.offlineNote}>{view.offlineNote}</Text> : null}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  card: { borderRadius: radius.card, backgroundColor: colors.surface, padding: 16, gap: 12 },
  cardIdle: { borderWidth: 1, borderColor: colors.border },
  // Borda 2: o padding cai 1 para o conteúdo não mudar de lugar.
  cardNew: { borderWidth: 2, borderColor: colors.primary, padding: 15 },
  pressed: { opacity: 0.85 },
  top: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  texts: { flex: 1, gap: 2 },
  titleRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', columnGap: 8 },
  type: { fontFamily: fonts.bodySemibold, fontSize: 17, color: colors.textPrimary, flexShrink: 1 },
  // Pencil: 12/700; o app carrega só até 600.
  newBadge: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: colors.primaryFill,
  },
  newText: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.onPrimary },
  // Retorno de contestação (M03): o mesmo tom de aviso do cartão no detalhe.
  returnBadge: {
    paddingVertical: 2,
    paddingHorizontal: 8,
    borderRadius: 10,
    backgroundColor: colors.warningSoft,
  },
  returnText: { fontFamily: fonts.bodySemibold, fontSize: 12, color: colors.warningStrong },
  problem: { fontFamily: fonts.body, fontSize: 15, color: colors.textPrimary },
  address: { fontFamily: fonts.body, fontSize: 15, color: colors.textSecondary },
  team: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary },
  distance: { alignItems: 'flex-end', gap: 2 },
  distanceText: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.primary },
  bottom: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 8 },
  badge: { paddingVertical: 6, paddingHorizontal: 10, borderRadius: radius.digit },
  badgeText: { fontFamily: fonts.bodySemibold, fontSize: 14 },
  reports: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingVertical: 6,
    paddingHorizontal: 10,
    borderRadius: radius.digit,
    backgroundColor: colors.bg,
  },
  reportsText: { fontFamily: fonts.body, fontSize: 14, color: colors.textSecondary },
  time: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary, flexShrink: 1 },
  // Discreto: informa, sem disputar com o status.
  offlineNote: { fontFamily: fonts.body, fontSize: 13, color: colors.textSecondary },
}));
