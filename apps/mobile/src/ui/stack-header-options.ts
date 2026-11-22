import { Platform } from 'react-native';
import type { ThemeColors } from './palette';

/**
 * Padrão das pilhas: sem cabeçalho (as abas e as telas de entrada desenham o próprio título) e,
 * quando uma tela liga o cabeçalho nativo (`ScreenHeader`), ele sai com as cores do app, sem
 * linha embaixo, e o voltar do iOS diz "Voltar". No iOS a cor de ação é o azul (tint); no
 * Android, os ícones do app bar ficam na cor do texto, como no Material.
 */
export function stackHeaderOptions(colors: ThemeColors) {
  return {
    headerShown: false,
    headerStyle: { backgroundColor: colors.bg },
    headerShadowVisible: false,
    headerTintColor: Platform.OS === 'ios' ? colors.primary : colors.textPrimary,
    headerTitleStyle: { color: colors.textPrimary },
    headerBackTitle: 'Voltar',
  } as const;
}
