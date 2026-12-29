import { Camera, Map as MapView, Marker } from '@maplibre/maplibre-react-native';
import type { GeoPoint } from '@alocidadao/shared';
import { WifiOff } from 'lucide-react-native';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AccessibilityInfo, StyleSheet, Text, View } from 'react-native';
import { mapBounds, markerOffsets } from '../../agent/agent-screen';
import type { AgentCardView } from '../../agent/agent-view';
import { CategoryIcon } from '../CategoryIcon';
import { fonts, space, makeStyles, useColors } from '../theme';
import { WorkOrderCard } from './WorkOrderCard';
import { useMapStyle } from '../map-style';

/** Estilo do mapa: OpenFreeMap, como no "Ajustar local". */
const EDGE = 48;
/** Intervalo em que o toque no mapa ainda é o mesmo toque do pino. */
const MARKER_PRESS_WINDOW_MS = 400;

export interface WorkOrderMapProps {
  items: readonly AgentCardView[];
  /** Posição do aparelho: o agente no mapa. */
  here: GeoPoint | null;
  online: boolean;
  /** Altura da barra de abas flutuante, que fica por cima do mapa. */
  bottomInset: number;
  onOpen: (id: string) => void;
}

/**
 * Modo Mapa da A1: um pino por atividade, na cor do grupo da atividade, e o agente. Tocar no
 * pino mostra o cartão da atividade; tocar no cartão abre o detalhe. Sem rede, só o aviso.
 */
export function WorkOrderMap({ items, here, online, bottomInset, onOpen }: WorkOrderMapProps) {
  const mapStyle = useMapStyle();
  const offsets = useMemo(() => markerOffsets(items), [items]);
  const styles = useStyles();
  const colors = useColors();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find((item) => item.id === selectedId) ?? null;
  // No Android o toque no pino também chega ao mapa logo depois: esse não limpa a escolha.
  const markerPress = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(markerPress.current ?? undefined), []);
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  }, [items]);
  // Estável: os pinos memorizados não são refeitos a cada mudança da tela (P5).
  const select = useCallback((id: string) => {
    clearTimeout(markerPress.current ?? undefined);
    markerPress.current = setTimeout(() => {
      markerPress.current = null;
    }, MARKER_PRESS_WINDOW_MS);
    setSelectedId(id);
    // O cartão abre no rodapé, longe do pino: o leitor de tela diz que ele abriu (A9).
    const item = itemsRef.current.find((candidate) => candidate.id === id);
    if (item) AccessibilityInfo.announceForAccessibility(`Cartão aberto: ${item.categoryName}`);
  }, []);
  const clearSelection = () => {
    if (markerPress.current === null) setSelectedId(null);
  };

  // Área inicial: todos os pinos e o agente. Depois disso, o mapa fica onde o agente deixar.
  const [initialBounds] = useState(() =>
    mapBounds([...items.map((item) => item.location), ...(here ? [here] : [])]),
  );
  const padding = useMemo(
    () => ({ top: EDGE, right: EDGE, bottom: bottomInset + EDGE, left: EDGE }),
    [bottomInset],
  );

  if (!online) {
    return (
      <View style={styles.offline}>
        <WifiOff size={28} color={colors.textSecondary} />
        <Text style={styles.offlineText}>O mapa precisa de internet.</Text>
      </View>
    );
  }

  return (
    <View style={styles.box}>
      <MapView
        style={StyleSheet.absoluteFill}
        mapStyle={mapStyle}
        compass={false}
        touchPitch={false}
        touchRotate={false}
        attributionPosition={{ bottom: bottomInset + 8, right: 8 }}
        logoPosition={{ bottom: bottomInset + 8, left: 8 }}
        onPress={clearSelection}
      >
        <Camera
          initialViewState={
            initialBounds
              ? { bounds: initialBounds, padding }
              : { center: [-49.255, -16.6799], zoom: 12 }
          }
        />
        {items.map((item) => {
          const [dx, dy] = offsets.get(item.id) ?? [0, 0];
          return (
            <WorkOrderPin
              key={item.id}
              id={item.id}
              lng={item.location.lng}
              lat={item.location.lat}
              dx={dx}
              dy={dy}
              icon={item.categoryIcon}
              group={item.categoryGroup}
              label={[item.categoryName, item.problemName, item.address, item.badge.label]
                .filter(Boolean)
                .join(', ')}
              active={item.id === selectedId}
              onSelect={select}
            />
          );
        })}
        {here ? (
          <Marker id="agent-here" lngLat={[here.lng, here.lat]}>
            <View style={styles.hereDot} accessible accessibilityLabel="Você está aqui" />
          </Marker>
        ) : null}
      </MapView>
      {selected ? (
        <View style={[styles.cardWrap, { bottom: bottomInset + 12 }]} pointerEvents="box-none">
          <WorkOrderCard view={selected} onPress={() => onOpen(selected.id)} />
        </View>
      ) : null}
    </View>
  );
}

interface WorkOrderPinProps {
  id: string;
  lng: number;
  lat: number;
  dx: number;
  dy: number;
  icon: AgentCardView['categoryIcon'];
  group: AgentCardView['categoryGroup'];
  label: string;
  active: boolean;
  onSelect: (id: string) => void;
}

/**
 * Pino de uma atividade. O `Marker` é uma View nativa por cima do mapa: memorizado e com
 * propriedades simples, ele só atravessa a ponte quando muda (P5).
 */
const WorkOrderPin = memo(function WorkOrderPin({
  id,
  lng,
  lat,
  dx,
  dy,
  icon,
  group,
  label,
  active,
  onSelect,
}: WorkOrderPinProps) {
  const styles = useStyles();
  const lngLat = useMemo<[number, number]>(() => [lng, lat], [lng, lat]);
  const offset = useMemo<[number, number]>(() => [dx, dy], [dx, dy]);
  return (
    <Marker id={`wo-${id}`} lngLat={lngLat} offset={offset} onPress={() => onSelect(id)}>
      <View
        style={[styles.pin, active && styles.pinActive]}
        accessible
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ selected: active }}
      >
        <CategoryIcon icon={icon} group={group} shape="circle" />
      </View>
    </Marker>
  );
});

const useStyles = makeStyles((colors) => ({
  box: { flex: 1, backgroundColor: colors.border },
  // Pino: o círculo da categoria (44) com aro `surface`; o selecionado ganha aro `text-primary`.
  pin: { padding: 3, borderRadius: 25, backgroundColor: colors.surface },
  pinActive: { backgroundColor: colors.textPrimary },
  hereDot: {
    width: 20,
    height: 20,
    borderRadius: 10,
    backgroundColor: colors.primary,
    borderWidth: 3,
    borderColor: colors.surface,
  },
  cardWrap: { position: 'absolute', left: space.gutter, right: space.gutter },
  offline: {
    flex: 1,
    alignItems: 'center',
    paddingTop: 48,
    paddingHorizontal: space.gutter,
    gap: 12,
  },
  offlineText: {
    fontFamily: fonts.body,
    fontSize: 16,
    color: colors.textSecondary,
    textAlign: 'center',
  },
}));
