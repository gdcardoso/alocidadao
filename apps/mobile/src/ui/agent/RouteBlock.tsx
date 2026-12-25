import { Navigation, Route as RouteIcon } from 'lucide-react-native';
import { Text, View } from 'react-native';
import type { AgentRouteView } from '../../agent/agent-view';
import { routeStopLabel, routeStopSpoken } from '../../agent/route-label';
import { openNavigationLink } from '../../lib/open-route';
import { PrimaryButton, SecondaryButton } from '../Button';
import { fonts, makeStyles, radius, useColors } from '../theme';
import { WorkOrderCard } from './WorkOrderCard';

export interface RouteBlockProps {
  route: AgentRouteView;
  onOpen: (workOrderId: string) => void;
}

/**
 * Bloco do roteiro na A1 (#13): nome e andamento, os botões do trajeto (Google Maps, em trechos
 * acima de 10 pendentes, e Waze até a próxima) e as paradas em ordem, com a próxima marcada.
 */
export function RouteBlock({ route, onOpen }: RouteBlockProps) {
  const styles = useStyles();
  const colors = useColors();
  const waze = route.wazeUrl;
  return (
    <View style={styles.block}>
      <View style={styles.header}>
        <RouteIcon size={20} color={colors.primary} />
        <View style={styles.texts}>
          <Text style={styles.name} accessibilityRole="header">
            Roteiro {route.name}
          </Text>
          <Text style={styles.progress}>{route.progress}</Text>
        </View>
      </View>
      {route.legs.length > 0 || route.wazeUrl ? (
        <View style={styles.buttons}>
          {route.legs.map((leg) => (
            <PrimaryButton
              key={leg.url}
              label={leg.label}
              icon={Navigation}
              size="medium"
              onPress={() => void openNavigationLink(leg.url)}
            />
          ))}
          {waze ? (
            <SecondaryButton
              label="Próxima parada no Waze"
              size="medium"
              onPress={() => void openNavigationLink(waze)}
            />
          ) : null}
        </View>
      ) : null}
      {route.stops.map((stop) => (
        <View key={stop.id} style={styles.stop}>
          <Text
            style={[styles.stopLabel, stop.isNext && styles.next]}
            importantForAccessibility="no"
            accessibilityElementsHidden
          >
            {routeStopLabel(stop)}
          </Text>
          <WorkOrderCard
            view={stop}
            labelPrefix={routeStopSpoken(stop)}
            onPress={() => onOpen(stop.id)}
          />
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  block: {
    gap: 12,
    padding: 12,
    borderRadius: radius.card,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.bg,
  },
  header: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  texts: { flex: 1, gap: 2 },
  name: { fontFamily: fonts.heading, fontSize: 18, color: colors.textPrimary },
  progress: { fontFamily: fonts.body, fontSize: 15, color: colors.textSecondary },
  buttons: { gap: 8 },
  stop: { gap: 6 },
  stopLabel: { fontFamily: fonts.bodySemibold, fontSize: 14, color: colors.textSecondary },
  next: { color: colors.primary },
}));
