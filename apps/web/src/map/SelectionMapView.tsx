import maplibregl, { type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { Minus, Plus } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { collapseAttribution } from './attribution';
import { MAP_LOCALE, MAP_STYLE_URL } from './map-style';
import {
  idsInBounds,
  metersPerPixel,
  ROUTE_SOURCE_ID,
  routeLineGeoJson,
  routeStops,
  SELECTION_PIN_LAYER_ID,
  SELECTION_SOURCE_ID,
  selectionGeoJson,
  selectionLayers,
  type SelectionPoint,
} from './selection-map';
import styles from './SelectionMap.module.css';
import { fetchStreetLegs, type LngLat, stopsKey } from './street-route';

export interface SelectionMapProps {
  points: readonly SelectionPoint[];
  selectedIds: ReadonlySet<string>;
  /**
   * Ordem das paradas: numera os pinos e desenha o trajeto, pelas ruas quando o serviço de rotas
   * responde (em linha reta até lá, ou se ele falhar).
   */
  order?: readonly string[];
  /** Clique num ponto: alterna a seleção dele. */
  onToggle?: (id: string) => void;
  /** Shift + arrastar: os pontos dentro do retângulo. */
  onSelectArea?: (ids: string[]) => void;
  /** Os pontos que estão na tela, a cada movimento (para "Selecionar os visíveis"). */
  onVisibleChange?: (ids: string[]) => void;
  label: string;
  className?: string;
}

/** Folga do enquadramento; embaixo, mais, para a atribuição do mapa não cobrir um pino. */
const PADDING = { top: 48, right: 48, bottom: 64, left: 48 };
const MAX_ZOOM = 16;

/** Retângulo `[[oeste, sul], [leste, norte]]` que contém os pontos. */
function boundsOf(points: readonly SelectionPoint[]): [[number, number], [number, number]] {
  const lngs = points.map((p) => p.location.lng);
  const lats = points.map((p) => p.location.lat);
  return [
    [Math.min(...lngs), Math.min(...lats)],
    [Math.max(...lngs), Math.max(...lats)],
  ];
}

/**
 * Mapa (MapLibre) para escolher pontos, sem agrupamento: cada relato é um pino, azul quando
 * selecionado. Com `order`, numera e liga as paradas. Não roda no jsdom: os testes o substituem.
 */
export function SelectionMap({
  points,
  selectedIds,
  order = [],
  onToggle,
  onSelectArea,
  onVisibleChange,
  label,
  className,
}: SelectionMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const framedRef = useRef(false);
  const callbacks = useRef({ onToggle, onSelectArea, onVisibleChange, points });
  const [ready, setReady] = useState(false);
  const [box, setBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  /** Dica do pino sob o mouse: posição na tela e as linhas do `hint`. */
  const [tip, setTip] = useState<{ x: number; y: number; lines: readonly string[] } | null>(null);
  const [street, setStreet] = useState<{ key: string; legs: LngLat[][] } | null>(null);
  const stops = routeStops(points, order);
  const key = stops.length >= 2 ? stopsKey(stops) : '';
  // Só vale o traçado das paradas de agora: ao reordenar, a reta volta até o novo chegar.
  const legs = street && street.key === key ? street.legs : null;

  useEffect(() => {
    callbacks.current = { onToggle, onSelectArea, onVisibleChange, points };
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    // Com os pontos já na mão, o mapa nasce enquadrado neles (sem passar pelo mapa-múndi).
    const initial = callbacks.current.points;
    const initialBounds = initial.length > 0 ? boundsOf(initial) : undefined;
    if (initialBounds) framedRef.current = true;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLE_URL,
      locale: MAP_LOCALE,
      ...(initialBounds
        ? { bounds: initialBounds, fitBoundsOptions: { padding: PADDING, maxZoom: MAX_ZOOM } }
        : {}),
      attributionControl: { compact: true },
      // O Shift + arrastar seleciona (abaixo) em vez de aproximar.
      boxZoom: false,
    });
    mapRef.current = map;
    const reportVisible = () => {
      const bounds = map.getBounds();
      callbacks.current.onVisibleChange?.(
        idsInBounds(callbacks.current.points, [
          bounds.getWest(),
          bounds.getSouth(),
          bounds.getEast(),
          bounds.getNorth(),
        ]),
      );
    };
    map.on('load', () => {
      collapseAttribution(map);
      map.addSource(ROUTE_SOURCE_ID, { type: 'geojson', data: routeLineGeoJson([], []) });
      map.addSource(SELECTION_SOURCE_ID, {
        type: 'geojson',
        data: selectionGeoJson([], new Set()),
      });
      for (const layer of selectionLayers()) map.addLayer(layer);
      map.on('click', SELECTION_PIN_LAYER_ID, (event: MapLayerMouseEvent) => {
        if (event.originalEvent.shiftKey) return;
        const id = event.features?.[0]?.properties?.id as string | undefined;
        if (id) callbacks.current.onToggle?.(id);
      });
      map.on('mousemove', SELECTION_PIN_LAYER_ID, (event: MapLayerMouseEvent) => {
        map.getCanvas().style.cursor = 'pointer';
        const feature = event.features?.[0];
        const id = feature?.properties?.id as string | undefined;
        const hint = callbacks.current.points.find((item) => item.id === id)?.hint;
        if (!feature || feature.geometry.type !== 'Point' || !hint?.length) return;
        const at = map.project(feature.geometry.coordinates as [number, number]);
        setTip({ x: at.x, y: at.y, lines: hint });
      });
      map.on('mouseleave', SELECTION_PIN_LAYER_ID, () => {
        map.getCanvas().style.cursor = '';
        setTip(null);
      });
      map.on('movestart', () => setTip(null));
      setReady(true);
    });
    map.on('moveend', reportVisible);

    // Shift + arrastar: desenha o retângulo e devolve os pinos dentro dele.
    const canvas = map.getCanvasContainer();
    let start: { x: number; y: number } | null = null;
    const point = (event: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      return { x: event.clientX - rect.left, y: event.clientY - rect.top };
    };
    const onMove = (event: MouseEvent) => {
      if (!start) return;
      const now = point(event);
      setBox({
        x: Math.min(start.x, now.x),
        y: Math.min(start.y, now.y),
        w: Math.abs(now.x - start.x),
        h: Math.abs(now.y - start.y),
      });
    };
    const onUp = (event: MouseEvent) => {
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      map.dragPan.enable();
      const from = start;
      start = null;
      setBox(null);
      if (!from) return;
      const to = point(event);
      if (Math.abs(to.x - from.x) < 4 && Math.abs(to.y - from.y) < 4) return;
      const features = map.queryRenderedFeatures(
        [
          [Math.min(from.x, to.x), Math.min(from.y, to.y)],
          [Math.max(from.x, to.x), Math.max(from.y, to.y)],
        ],
        { layers: [SELECTION_PIN_LAYER_ID] },
      );
      const ids = [...new Set(features.map((f) => f.properties?.id as string).filter(Boolean))];
      if (ids.length > 0) callbacks.current.onSelectArea?.(ids);
    };
    const onDown = (event: MouseEvent) => {
      if (!event.shiftKey || event.button !== 0 || !callbacks.current.onSelectArea) return;
      event.preventDefault();
      map.dragPan.disable();
      start = point(event);
      document.addEventListener('mousemove', onMove);
      document.addEventListener('mouseup', onUp);
    };
    canvas.addEventListener('mousedown', onDown, true);

    const observer = new ResizeObserver(() => map.resize());
    observer.observe(container);
    return () => {
      canvas.removeEventListener('mousedown', onDown, true);
      document.removeEventListener('mousemove', onMove);
      document.removeEventListener('mouseup', onUp);
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Pede o traçado pelas ruas quando as paradas (ou a ordem delas) mudam.
  useEffect(() => {
    if (!key) return;
    const controller = new AbortController();
    void fetchStreetLegs(
      key.split(';').map((pair) => pair.split(',').map(Number) as LngLat),
      controller.signal,
    ).then((found) => {
      if (found) setStreet({ key, legs: found });
    });
    return () => controller.abort();
  }, [key]);

  // Desenha os pinos e o trajeto; o leque dos colados depende do zoom, então refaz ao fim dele.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    const draw = () => {
      const mpp = metersPerPixel(map.getZoom(), map.getCenter().lat);
      map
        .getSource<GeoJSONSource>(SELECTION_SOURCE_ID)
        ?.setData(selectionGeoJson(points, selectedIds, order, mpp));
      map
        .getSource<GeoJSONSource>(ROUTE_SOURCE_ID)
        ?.setData(routeLineGeoJson(points, order, mpp, legs));
    };
    draw();
    map.on('zoomend', draw);
    return () => {
      map.off('zoomend', draw);
    };
  }, [ready, points, selectedIds, order, legs]);

  // Enquadra os pontos na primeira vez que eles chegam.
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || framedRef.current || points.length === 0) return;
    framedRef.current = true;
    map.fitBounds(boundsOf(points), { padding: PADDING, maxZoom: MAX_ZOOM, duration: 0 });
  }, [ready, points]);

  return (
    <div
      className={className ? `${styles.frame} ${className}` : styles.frame}
      role="region"
      aria-label={label}
    >
      <div ref={containerRef} className={styles.canvas} />
      {/* O mesmo zoom do Mapa: juntar uma área não depende da rodinha nem do gesto (A252). */}
      <div className={styles.zoom}>
        <button
          type="button"
          className={styles.zoomButton}
          aria-label="Aproximar"
          onClick={() => mapRef.current?.zoomIn()}
        >
          <Plus size={18} aria-hidden="true" />
        </button>
        <button
          type="button"
          className={styles.zoomButton}
          aria-label="Afastar"
          onClick={() => mapRef.current?.zoomOut()}
        >
          <Minus size={18} aria-hidden="true" />
        </button>
      </div>
      {tip ? (
        <div
          // Perto do topo, a dica abre para baixo do pino: para cima, a borda do mapa a cortava.
          className={tip.y < 110 ? `${styles.tip} ${styles.tipBelow}` : styles.tip}
          style={{ left: tip.x, top: tip.y }}
          aria-hidden="true"
        >
          {tip.lines.map((line, index) => (
            <span key={index} className={index === 0 ? styles.tipTitle : undefined}>
              {line}
            </span>
          ))}
        </div>
      ) : null}
      {box ? (
        <div
          className={styles.box}
          style={{ left: box.x, top: box.y, width: box.w, height: box.h }}
        />
      ) : null}
    </div>
  );
}
