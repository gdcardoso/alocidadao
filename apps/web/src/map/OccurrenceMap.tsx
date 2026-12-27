import type { OccurrencePoint } from '@alocidadao/shared';
import { Minus, Plus } from 'lucide-react';
import maplibregl, { type GeoJSONSource, type MapLayerMouseEvent } from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { useEffect, useRef, useState } from 'react';
import { collapseAttribution } from './attribution';
import {
  CLUSTER_PROPERTIES,
  clusterLayers,
  RISK_MARKER_IMAGE,
  riskMarkerImage,
  MAP_LOCALE,
  MAP_STYLE_URL,
  PIN_LAYER_ID,
  pointsToGeoJson,
  SELECTION_LAYER_IDS,
  selectionFilter,
  SOURCE_ID,
} from './map-style';
import { MapLegend } from './MapLegend';
import styles from './MapPage.module.css';

/** Ponto para onde o mapa voa (busca); `seq` muda a cada pedido, mesmo para o mesmo lugar. */
export interface MapFocus {
  lat: number;
  lng: number;
  seq: number;
}

export interface OccurrenceMapProps {
  items: readonly OccurrencePoint[];
  /** Limite da prefeitura `[oeste, sul, leste, norte]`, para o enquadramento inicial. */
  bounds: [number, number, number, number] | null;
  selectedId: string | null;
  focus: MapFocus | null;
  onSelect: (occurrenceId: string) => void;
}

/** Zoom de quem vem da busca: acima do `clusterMaxZoom`, o ponto aparece sozinho. */
const FOCUS_ZOOM = 17;
/** Zoom mínimo ao deslizar até o ponto aberto. */
const OPENED_ZOOM = 15;
const FIRST_POINT_ZOOM = 14;

/**
 * Mapa real (MapLibre) com os pinos agrupados. Clicar num grupo aproxima; clicar num ponto
 * chama `onSelect`. Zoom e legenda do Pencil por cima. Não roda no jsdom: sem teste unitário.
 */
/**
 * Folgas da parte do mapa que fica à vista: no desktop, a legenda ocupa o canto de baixo à
 * esquerda e o botão "Ver em lista" o de cima à direita.
 */
function visibleArea(height: number) {
  // Pela largura da tela, não do mapa: com a gaveta aberta, o mapa de um desktop fica com menos
  // de 768 e ganhava as folgas do celular, sem contar a legenda aberta (A248).
  if (window.innerWidth < 768) return { top: 70, right: 40, bottom: 90, left: 40 };
  return { top: 70, right: 60, bottom: Math.min(240, height / 3), left: 60 };
}

export function OccurrenceMap({ items, bounds, selectedId, focus, onSelect }: OccurrenceMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const initialBoundsRef = useRef(bounds);
  // Enquadrou pelos pontos (ou por um ponto aberto/buscado): só uma vez, filtros não reenquadram.
  const framedRef = useRef(false);
  const onSelectRef = useRef(onSelect);
  const selectedIdRef = useRef(selectedId);
  const openedFramedRef = useRef(false);
  /** Destino do voo da busca em andamento; some quando o mapa para. */
  const flightRef = useRef<maplibregl.FlyToOptions | null>(null);
  const [ready, setReady] = useState(false);
  /** Ponto a manter à vista e até quando (ms) a checagem vale. */
  const revealRef = useRef<{ id: string; until: number } | null>(null);
  const revealSelectedRef = useRef(() => {});

  useEffect(() => {
    onSelectRef.current = onSelect;
    selectedIdRef.current = selectedId;
  });

  // Cria o mapa uma vez; o limite da prefeitura só vale para o enquadramento inicial.
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const initialBounds = initialBoundsRef.current;
    const map = new maplibregl.Map({
      container,
      style: MAP_STYLE_URL,
      locale: MAP_LOCALE,
      ...(initialBounds ? { bounds: initialBounds, fitBoundsOptions: { padding: 40 } } : {}),
      attributionControl: { compact: true },
    });
    mapRef.current = map;

    map.on('load', () => {
      collapseAttribution(map);
      map.addSource(SOURCE_ID, {
        type: 'geojson',
        data: pointsToGeoJson([]),
        cluster: true,
        clusterRadius: 50,
        clusterMaxZoom: 16,
        clusterProperties: CLUSTER_PROPERTIES,
      });
      // Marca de risco (#11), usada pela camada de risco no canto do pino.
      if (!map.hasImage(RISK_MARKER_IMAGE)) {
        map.addImage(RISK_MARKER_IMAGE, riskMarkerImage(), { pixelRatio: 2 });
      }
      for (const layer of clusterLayers()) map.addLayer(layer);

      map.on('click', PIN_LAYER_ID, (event: MapLayerMouseEvent) => {
        const feature = event.features?.[0];
        if (!feature || feature.geometry.type !== 'Point') return;
        const center = feature.geometry.coordinates as [number, number];
        const clusterId = feature.properties?.cluster_id as number | undefined;
        if (clusterId !== undefined) {
          const source = map.getSource<GeoJSONSource>(SOURCE_ID);
          void source
            ?.getClusterExpansionZoom(clusterId)
            .then((zoom) => map.easeTo({ center, zoom }));
          return;
        }
        const id = feature.properties?.id as string | undefined;
        if (id) onSelectRef.current(id);
      });
      map.on('mouseenter', PIN_LAYER_ID, () => {
        map.getCanvas().style.cursor = 'pointer';
      });
      map.on('mouseleave', PIN_LAYER_ID, () => {
        map.getCanvas().style.cursor = '';
      });
      setReady(true);
    });

    map.on('moveend', () => {
      flightRef.current = null;
    });

    // O painel do ponto abre e fecha: o mapa acompanha a largura. O voo do MapLibre fixa o
    // ponto da tela no início; se o painel abre no meio do voo, voa de novo para o ponto
    // terminar no centro do mapa já estreito.
    const observer = new ResizeObserver(() => {
      // O resize também dispara `moveend`: guarda o destino antes.
      const flight = flightRef.current;
      map.resize();
      if (flight) {
        // O flyTo para o voo anterior (outro `moveend`): o destino volta depois dele.
        map.flyTo(flight);
        flightRef.current = flight;
      } else {
        revealSelectedRef.current();
      }
    });
    observer.observe(container);
    return () => {
      observer.disconnect();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    map.getSource<GeoJSONSource>(SOURCE_ID)?.setData(pointsToGeoJson(items));
    // Link com `?ocorrencia=`: na primeira carga, o mapa abre no ponto escolhido.
    const opened = items.find((item) => item.id === selectedIdRef.current);
    if (!openedFramedRef.current && opened) {
      openedFramedRef.current = true;
      framedRef.current = true;
      map.resize();
      map.jumpTo({ center: [opened.location.lng, opened.location.lat], zoom: FOCUS_ZOOM });
      return;
    }
    // Primeira carga: enquadra as ocorrências, não a cidade inteira (o limite da prefeitura é
    // só o ponto de partida). Com um ponto, centraliza nele.
    const first = items[0];
    if (!framedRef.current && first) {
      framedRef.current = true;
      if (items.length === 1) {
        map.jumpTo({ center: [first.location.lng, first.location.lat], zoom: FIRST_POINT_ZOOM });
      } else {
        const lngs = items.map((item) => item.location.lng);
        const lats = items.map((item) => item.location.lat);
        map.fitBounds(
          [
            [Math.min(...lngs), Math.min(...lats)],
            [Math.max(...lngs), Math.max(...lats)],
          ],
          {
            // A legenda ocupa o canto de baixo à esquerda (aberta na tela larga; fechada, o botão
            // dela): folga maior desse lado, também no celular (A326).
            padding:
              map.getContainer().clientWidth >= 1280
                ? { top: 90, right: 90, bottom: 90, left: 300 }
                : map.getContainer().clientWidth >= 768
                  ? { top: 70, right: 70, bottom: 90, left: 70 }
                  : { top: 50, right: 50, bottom: 80, left: 50 },
            maxZoom: FIRST_POINT_ZOOM + 1,
            duration: 0,
          },
        );
      }
    }
    if (items.length > 0) openedFramedRef.current = true;
  }, [ready, items]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map) return;
    for (const id of SELECTION_LAYER_IDS) map.setFilter(id, selectionFilter(selectedId));
  }, [ready, selectedId]);

  // Ponto aberto (no próprio mapa, pela lista, pelo J/K ou pela URL): se ficou atrás da
  // legenda, da gaveta ou fora da vista, o mapa desliza até ele. A gaveta que abre estreita o
  // mapa e mantém o centro, o que pode esconder até o pino clicado (A248): por isso a conta
  // se refaz quando o mapa muda de tamanho, enquanto a abertura é recente.
  const itemsRef = useRef(items);
  useEffect(() => {
    itemsRef.current = items;
  });
  useEffect(() => {
    revealSelectedRef.current = () => {
      const map = mapRef.current;
      const reveal = revealRef.current;
      if (!map || !reveal) return;
      if (Date.now() > reveal.until) {
        revealRef.current = null;
        return;
      }
      const opened = itemsRef.current.find((item) => item.id === reveal.id);
      if (!opened) return;
      const { clientWidth: width, clientHeight: height } = map.getContainer();
      const safe = visibleArea(height);
      const point = map.project([opened.location.lng, opened.location.lat]);
      const inside =
        point.x >= safe.left &&
        point.x <= width - safe.right &&
        point.y >= safe.top &&
        point.y <= height - safe.bottom;
      if (inside) return;
      map.easeTo({
        center: [opened.location.lng, opened.location.lat],
        // Perto o bastante para o ponto sair do grupo, sem o salto do zoom da busca.
        zoom: Math.max(map.getZoom(), OPENED_ZOOM),
        padding: safe,
        duration: 400,
      });
    };
  });
  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !selectedId) {
      revealRef.current = null;
      return;
    }
    revealRef.current = { id: selectedId, until: Date.now() + 1500 };
    // A gaveta ao lado acabou de abrir: mede o mapa de novo antes de decidir.
    map.resize();
    revealSelectedRef.current();
    // E confere de novo quando o layout assentar (fontes, rolagem, gaveta).
    const timer = window.setTimeout(() => {
      map.resize();
      revealSelectedRef.current();
    }, 350);
    return () => window.clearTimeout(timer);
  }, [ready, selectedId]);

  useEffect(() => {
    const map = mapRef.current;
    if (!ready || !map || !focus) return;
    framedRef.current = true;
    // O painel do ponto abre junto com a busca: mede o mapa antes de voar.
    map.resize();
    const flight = {
      center: [focus.lng, focus.lat] as [number, number],
      zoom: Math.max(map.getZoom(), FOCUS_ZOOM),
    };
    map.flyTo(flight);
    flightRef.current = flight;
  }, [ready, focus]);

  return (
    <>
      {/* O CSS do MapLibre põe `position: relative` no contêiner: a moldura absoluta fica por fora. */}
      <div className={styles.map}>
        <div ref={containerRef} className={styles.mapCanvas} />
      </div>
      <div className={styles.zoom}>
        <button
          type="button"
          className={styles.zoomButton}
          aria-label="Aproximar"
          onClick={() => mapRef.current?.zoomIn()}
        >
          <Plus size={18} />
        </button>
        <button
          type="button"
          className={styles.zoomButton}
          aria-label="Afastar"
          onClick={() => mapRef.current?.zoomOut()}
        >
          <Minus size={18} />
        </button>
      </div>
      <MapLegend />
    </>
  );
}
