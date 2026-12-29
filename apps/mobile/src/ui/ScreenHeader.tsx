import { router, Stack, type Href } from 'expo-router';
import { HeaderBackButton } from 'expo-router/react-navigation';
import { X } from 'lucide-react-native';
import { Platform, Pressable, Text, View } from 'react-native';
import { makeStyles, useColors } from './theme';

export interface ScreenHeaderProps {
  title?: string;
  /** Segunda linha (ex.: "Protocolo 2026-000123"). */
  subtitle?: string;
  /**
   * `back` (padrão): o voltar do próprio sistema (seta no Android, chevron "Voltar" no iOS,
   * com o gesto de cada um). `close`: tarefa que se abandona (Nova, Concluir, Impedimento),
   * com Fechar (X) no Android e "Cancelar" no iOS, chamando `onClose`.
   */
  nav?: 'back' | 'close';
  onClose?: () => void;
  /**
   * Tela aberta sem nada atrás (ex.: link de push): no lugar do voltar, que o sistema não
   * mostra, um voltar que leva a esta rota.
   */
  fallbackHref?: Href;
}

/**
 * Cabeçalho nativo da tela (etapa 1 do adaptive). Não desenha nada no corpo: configura o
 * cabeçalho da pilha, que já cuida da área segura do topo, do título e do voltar.
 */
export function ScreenHeader({
  title,
  subtitle,
  nav = 'back',
  onClose,
  fallbackHref,
}: ScreenHeaderProps) {
  const colors = useColors();
  const tint = Platform.OS === 'ios' ? colors.primary : colors.textPrimary;
  const headerLeft =
    nav === 'close' && onClose
      ? () => <CloseButton onPress={onClose} tint={tint} />
      : fallbackHref && !router.canGoBack()
        ? () => (
            <HeaderBackButton
              tintColor={tint}
              label="Voltar"
              onPress={() => router.replace(fallbackHref)}
            />
          )
        : undefined;
  return (
    <Stack.Screen
      options={{
        headerShown: true,
        title: title ?? '',
        headerTitle: subtitle
          ? // As opções da pilha recebem funções de renderização (padrão do React Navigation).
            // oxlint-disable-next-line react/no-unstable-nested-components
            () => <TitleWithSubtitle title={title ?? ''} subtitle={subtitle} />
          : undefined,
        headerLeft,
      }}
    />
  );
}

/** Fechar: X no Android (botão de ícone de 48), "Cancelar" no iOS. */
function CloseButton({ onPress, tint }: { onPress: () => void; tint: string }) {
  const styles = useStyles();
  if (Platform.OS === 'ios') {
    return (
      <Pressable onPress={onPress} accessibilityRole="button" hitSlop={8}>
        {({ pressed }) => (
          <Text style={[styles.cancel, { color: tint }, pressed && styles.pressed]}>Cancelar</Text>
        )}
      </Pressable>
    );
  }
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel="Fechar"
      android_ripple={{ borderless: true, radius: 24 }}
      style={styles.iconButton}
    >
      <X size={24} color={tint} />
    </Pressable>
  );
}

/** Título e subtítulo: à esquerda no Android, centralizados no iOS (como o título do sistema). */
function TitleWithSubtitle({ title, subtitle }: { title: string; subtitle: string }) {
  const styles = useStyles();
  const ios = Platform.OS === 'ios';
  return (
    <View style={ios ? styles.titleBoxIos : styles.titleBox} accessible accessibilityRole="header">
      <Text style={ios ? styles.titleIos : styles.title} numberOfLines={1}>
        {title}
      </Text>
      {/* Duas linhas: no Concluir e no Impedimento o endereço só aparece aqui (A8). */}
      <Text style={styles.subtitle} numberOfLines={2}>
        {subtitle}
      </Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  cancel: { fontSize: 17 },
  pressed: { opacity: 0.5 },
  iconButton: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    marginLeft: -12,
  },
  titleBox: { alignItems: 'flex-start' },
  titleBoxIos: { alignItems: 'center' },
  // Android: título do app bar (22); iOS: título da barra (17, semibold).
  title: { fontSize: 20, fontWeight: '500', color: colors.textPrimary },
  titleIos: { fontSize: 17, fontWeight: '600', color: colors.textPrimary },
  subtitle: { fontSize: 13, color: colors.textSecondary },
}));
