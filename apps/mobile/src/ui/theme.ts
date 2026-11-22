import {
  StyleSheet,
  useColorScheme,
  type ImageStyle,
  type TextStyle,
  type ViewStyle,
} from 'react-native';
import { palettes, type ColorScheme, type ThemeColors } from './palette';

export { palettes, type ColorScheme, type ColorToken, type ThemeColors } from './palette';

/** Tema do aparelho; sem preferência, claro. */
export function useScheme(): ColorScheme {
  return useColorScheme() === 'dark' ? 'dark' : 'light';
}

/** Cores do tema atual, para o que não está em estilo (ícones, indicadores, SVG). */
export function useColors(): ThemeColors {
  return palettes[useScheme()];
}

/**
 * Estilos que dependem do tema: `const useStyles = makeStyles((colors) => ({ ... }))` no
 * módulo e `const styles = useStyles()` no componente. Cada tema monta a folha uma vez só.
 */
type NamedStyles = Record<string, ViewStyle | TextStyle | ImageStyle>;

export function makeStyles<S extends NamedStyles>(
  factory: (colors: ThemeColors) => S & NamedStyles,
): () => Readonly<S> {
  const cache: Partial<Record<ColorScheme, Readonly<S>>> = {};
  return function useStyles() {
    const scheme = useScheme();
    return (cache[scheme] ??= StyleSheet.create(factory(palettes[scheme])));
  };
}

/** Nomes registrados pelo useFonts (ver fonts.ts). */
export const fonts = {
  heading: 'Lexend_600SemiBold',
  headingMedium: 'Lexend_500Medium',
  body: 'SourceSans3_400Regular',
  bodyMedium: 'SourceSans3_500Medium',
  bodySemibold: 'SourceSans3_600SemiBold',
} as const;

export const radius = { check: 6, digit: 14, field: 16, card: 20, pill: 999 } as const;

export const space = { gutter: 20, gutterAuth: 24, section: 24 } as const;

/** Opacidade de botão desativado no Pencil. */
export const DISABLED_OPACITY = 0.45;
