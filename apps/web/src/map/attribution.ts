import type { Map as MapLibreMap } from 'maplibre-gl';

/**
 * O crédito compacto do MapLibre começa aberto e, em telas estreitas, cobre a legenda ou um pino
 * (no mapa do roteiro, ~40 dos 220 px). Fecha ao carregar; continua a um toque no "i".
 */
export function collapseAttribution(map: MapLibreMap) {
  map
    .getContainer()
    .querySelectorAll('.maplibregl-ctrl-attrib.maplibregl-compact-show')
    .forEach((el) => {
      el.classList.remove('maplibregl-compact-show');
      el.removeAttribute('open');
    });
}
