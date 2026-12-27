import { useScheme } from './theme';

/** Estilos do OpenFreeMap: `liberty` no tema claro, `dark` no escuro (M14). */
const MAP_STYLES = {
  light: 'https://tiles.openfreemap.org/styles/liberty',
  dark: 'https://tiles.openfreemap.org/styles/dark',
} as const;

/** Estilo do mapa que acompanha o tema do aparelho: no escuro, o mapa claro ofuscava a tela. */
export function useMapStyle(): string {
  return MAP_STYLES[useScheme()];
}
