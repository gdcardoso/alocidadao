import {
  DEADLINE_STATUSES,
  pinStyleFor,
  type DeadlineStatus,
  type OccurrencePoint,
} from '@alocidadao/shared';
import type { ExpressionSpecification, FilterSpecification, LayerSpecification } from 'maplibre-gl';

/** Mesmo estilo do app. */
export const MAP_STYLE_URL = 'https://tiles.openfreemap.org/styles/liberty';
/**
 * Textos do MapLibre em português: sem isto, o leitor de tela ouve "Map" e "Map marker" e os
 * botões dizem "Zoom in". Cada mapa pode trocar o título e o do marcador pelo que ele mostra.
 */
export const MAP_LOCALE: Record<string, string> = {
  'AttributionControl.MapFeedback': 'Sugerir correção no mapa',
  'AttributionControl.ToggleAttribution': 'Mostrar ou esconder os créditos do mapa',
  'CooperativeGesturesHandler.MacHelpText': 'Use ⌘ + rolagem para aproximar o mapa',
  'CooperativeGesturesHandler.WindowsHelpText': 'Use Ctrl + rolagem para aproximar o mapa',
  'CooperativeGesturesHandler.MobileHelpText': 'Use dois dedos para mover o mapa',
  'FullscreenControl.Enter': 'Tela cheia',
  'FullscreenControl.Exit': 'Sair da tela cheia',
  'GeolocateControl.FindMyLocation': 'Mostrar onde estou',
  'GeolocateControl.LocationNotAvailable': 'Localização indisponível',
  'LogoControl.Title': 'Logotipo do MapLibre',
  'Map.Title': 'Mapa',
  'Marker.Title': 'Ponto no mapa',
  'NavigationControl.ResetBearing': 'Arraste para girar o mapa, clique para voltar ao norte',
  'NavigationControl.ZoomIn': 'Aproximar',
  'NavigationControl.ZoomOut': 'Afastar',
  'Popup.Close': 'Fechar',
};

export const SOURCE_ID = 'occurrences';
export const PIN_LAYER_ID = 'occurrence-pins';
export const RISK_MARKER_LAYER_ID = 'occurrence-risk-marker';
export const RISK_MARKER_IMAGE = 'risk-marker';

/** O MapLibre não lê variáveis CSS: estas cores repetem `--primary`, `--warning` e `--danger`. */
export const PIN_COLORS = { primary: '#0057B8', warning: '#A14A08', danger: '#B91C1C' } as const;
const PIN_STROKE = '#FFFFFF';
const SELECTED_GLOW = '#1557B0';

/**
 * Cor do pino pela situação do prazo, a mesma regra das filas: atrasada é âmbar (`--warning`),
 * nunca vermelho (o vermelho fica para ação destrutiva). Vencendo é o amarelo da marca, com o
 * número escuro (`DEADLINE_PIN_TEXT`); no prazo, `--success`; sem prazo, cinza.
 */
export const DEADLINE_PIN_COLORS: Record<DeadlineStatus, string> = {
  none: '#64748B',
  on_time: '#007a4a',
  due_soon: '#F2C300',
  overdue: PIN_COLORS.warning,
};

/** Cor do número no pino: escuro sobre o amarelo (contraste), branco nos outros. */
export const DEADLINE_PIN_TEXT: Record<DeadlineStatus, string> = {
  none: '#FFFFFF',
  on_time: '#FFFFFF',
  due_soon: '#0F172A',
  overdue: '#FFFFFF',
};

/** Peso de cada situação, na ordem do pior: none < on_time < due_soon < overdue. */
export const DEADLINE_WEIGHT: Record<DeadlineStatus, number> = {
  none: 0,
  on_time: 1,
  due_soon: 2,
  overdue: 3,
};

/** Guarda o pior prazo de cada grupo em `worstDeadline` (máximo do peso). */
export const CLUSTER_PROPERTIES = {
  worstDeadline: ['max', ['get', 'deadlineWeight']],
  // Algum ponto do grupo com risco (#11): 1 ou 0.
  anyRisk: ['max', ['get', 'risk']],
} as const;

/** O ponto (`risk`) ou algum ponto do grupo (`anyRisk`) indicou risco nas perguntas (#11). */
export const RISK_FILTER: FilterSpecification = [
  '==',
  ['coalesce', ['get', 'anyRisk'], ['get', 'risk']],
  1,
];

/** Peso do grupo (`worstDeadline`) ou do ponto sozinho (`deadlineWeight`). */
const DEADLINE_WEIGHT_OF: ExpressionSpecification = [
  'coalesce',
  ['get', 'worstDeadline'],
  ['get', 'deadlineWeight'],
];

/** Cor por situação (`match` no peso), a partir de uma tabela de cores. */
function byDeadline(colors: Record<DeadlineStatus, string>): ExpressionSpecification {
  const branches = DEADLINE_STATUSES.flatMap((status) => [DEADLINE_WEIGHT[status], colors[status]]);
  return ['match', DEADLINE_WEIGHT_OF, ...branches, colors.none] as ExpressionSpecification;
}

/** Cor do círculo: uma por situação. */
function deadlineColor(): ExpressionSpecification {
  return byDeadline(DEADLINE_PIN_COLORS);
}

/**
 * Número do pino: no grupo, quantas ocorrências ele junta (`point_count`, o mesmo que o resumo
 * conta); no ponto sozinho, os relatos da ocorrência. O anel do grupo distingue os dois.
 */
const PIN_NUMBER: ExpressionSpecification = [
  'case',
  ['has', 'point_count'],
  ['get', 'point_count'],
  ['get', 'requestCount'],
];

/**
 * Monta `['step', número, …]` a partir de `pinStyleFor`, criando um degrau a cada mudança
 * de valor entre 1 e 16 (acima disso a faixa não muda).
 */
function pinStep<T extends string | number>(
  pick: (style: ReturnType<typeof pinStyleFor>) => T,
): ExpressionSpecification {
  const base = pick(pinStyleFor(1));
  const stops: (string | number)[] = [];
  let current = base;
  for (let count = 2; count <= 16; count += 1) {
    const value = pick(pinStyleFor(count));
    if (value !== current) {
      stops.push(count, value);
      current = value;
    }
  }
  return ['step', PIN_NUMBER, base, ...stops] as ExpressionSpecification;
}

/** Pontos sozinhos com este id: o pino selecionado. Sem seleção, nada casa. */
export function selectionFilter(selectedId: string | null): FilterSpecification {
  if (!selectedId) return ['==', ['get', 'id'], ''];
  return ['all', ['!', ['has', 'point_count']], ['==', ['get', 'id'], selectedId]];
}

/** Camadas dos pinos: brilho do selecionado, círculo (tamanho pelos relatos, cor pelo prazo) e o número. */
export function clusterLayers(selectedId: string | null = null): LayerSpecification[] {
  const radius = pinStep((style) => style.size / 2);
  return [
    {
      id: 'occurrence-selected-glow',
      type: 'circle',
      source: SOURCE_ID,
      filter: selectionFilter(selectedId),
      paint: {
        'circle-radius': ['+', radius, 10],
        'circle-color': SELECTED_GLOW,
        'circle-opacity': 0.67,
        'circle-blur': 0.6,
      },
    },
    {
      id: PIN_LAYER_ID,
      type: 'circle',
      source: SOURCE_ID,
      paint: {
        'circle-radius': radius,
        'circle-color': deadlineColor(),
        'circle-stroke-color': PIN_STROKE,
        'circle-stroke-width': 3,
      },
    },
    {
      // Anel de fora nos grupos: diz que o número conta ocorrências, não relatos.
      id: 'occurrence-cluster-ring',
      type: 'circle',
      source: SOURCE_ID,
      filter: ['has', 'point_count'],
      paint: {
        'circle-radius': ['+', radius, 5],
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-stroke-color': deadlineColor(),
        'circle-stroke-width': 2,
        'circle-stroke-opacity': 0.55,
      },
    },
    {
      id: 'occurrence-selected-ring',
      type: 'circle',
      source: SOURCE_ID,
      filter: selectionFilter(selectedId),
      paint: {
        'circle-radius': radius,
        'circle-color': 'rgba(0, 0, 0, 0)',
        'circle-stroke-color': PIN_STROKE,
        'circle-stroke-width': 4,
      },
    },
    {
      // Número só no grupo, e sempre de ocorrências (o que o resumo conta). No pino sozinho, o
      // número de relatos fazia o mesmo círculo contar duas coisas (A298): os relatos ficam no
      // tamanho do pino, na lista e na gaveta.
      id: 'occurrence-pin-labels',
      type: 'symbol',
      source: SOURCE_ID,
      filter: ['has', 'point_count'],
      layout: {
        'text-field': ['to-string', PIN_NUMBER],
        'text-font': ['Noto Sans Bold'],
        'text-size': ['step', PIN_NUMBER, 15, 11, 18],
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: { 'text-color': byDeadline(DEADLINE_PIN_TEXT) },
    },
    {
      // Risco (#11): marca vermelha com "!" no canto de cima do pino, por cima de tudo. Era um
      // segundo anel, e "anel" já quer dizer grupo; a gaveta e a lista dizem "Risco" em texto.
      id: RISK_MARKER_LAYER_ID,
      type: 'symbol',
      source: SOURCE_ID,
      filter: RISK_FILTER,
      layout: {
        'icon-image': RISK_MARKER_IMAGE,
        'icon-offset': riskMarkerOffset(),
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
      },
    },
  ];
}

/**
 * Deslocamento da marca de risco até o canto de cima à direita do pino (um pouco mais longe no
 * grupo, que tem o anel de fora): um degrau por tamanho de pino, como o raio.
 */
function riskMarkerOffset(): ExpressionSpecification {
  const distance = (count: number, extra: number) =>
    Math.round((pinStyleFor(count).size / 2) * 0.72) + extra;
  const literal = (d: number) => ['literal', [d, -d]];
  const steps = (extra: number) => {
    const stops: unknown[] = [];
    let current = distance(1, extra);
    for (let count = 2; count <= 16; count += 1) {
      const next = distance(count, extra);
      if (next !== current) {
        stops.push(count, literal(next));
        current = next;
      }
    }
    return ['step', PIN_NUMBER, literal(distance(1, extra)), ...stops];
  };
  return ['case', ['has', 'point_count'], steps(4), steps(0)] as unknown as ExpressionSpecification;
}

/**
 * Imagem da marca de risco (18×18 na tela, desenhada a 2×): círculo `--danger` com borda branca
 * e um "!" branco. Gerada pixel a pixel, sem canvas.
 */
export function riskMarkerImage(): { width: number; height: number; data: Uint8Array } {
  const size = 36;
  const data = new Uint8Array(size * size * 4);
  const center = size / 2;
  const red = [0xb9, 0x1c, 0x1c];
  for (let y = 0; y < size; y += 1) {
    for (let x = 0; x < size; x += 1) {
      const dist = Math.hypot(x + 0.5 - center, y + 0.5 - center);
      if (dist > 17.5) continue;
      const bang =
        Math.abs(x + 0.5 - center) <= 2.5 && ((y >= 8 && y <= 21) || (y >= 25 && y <= 28));
      const white = dist > 14 || bang;
      const color = white ? [255, 255, 255] : red;
      const i = (y * size + x) * 4;
      data[i] = color[0]!;
      data[i + 1] = color[1]!;
      data[i + 2] = color[2]!;
      data[i + 3] = 255;
    }
  }
  return { width: size, height: size, data };
}

/** Camadas que mudam com a seleção. */
export const SELECTION_LAYER_IDS = ['occurrence-selected-glow', 'occurrence-selected-ring'];

export interface PointFeatureCollection {
  type: 'FeatureCollection';
  features: {
    type: 'Feature';
    geometry: { type: 'Point'; coordinates: [number, number] };
    properties: { id: string; requestCount: number; deadlineWeight: number; risk: 0 | 1 };
  }[];
}

export function pointsToGeoJson(items: readonly OccurrencePoint[]): PointFeatureCollection {
  return {
    type: 'FeatureCollection',
    features: items.map((item) => ({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [item.location.lng, item.location.lat] },
      properties: {
        id: item.id,
        requestCount: item.requestCount,
        deadlineWeight: DEADLINE_WEIGHT[item.deadlineStatus],
        risk: item.hasRisk ? 1 : 0,
      },
    })),
  };
}
