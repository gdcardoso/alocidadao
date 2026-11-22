import { Camera } from 'lucide-react-native';
import { Platform, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { makeStyles, useColors } from './theme';

export interface NewRequestActionProps {
  onPress: () => void;
}

/**
 * A ação principal do cidadão, no padrão de cada sistema (etapa 1 do adaptive):
 * - Android: FAB estendido do Material, "Nova" com câmera, no canto inferior direito.
 * - iOS: botão grande "Nova solicitação", fixo acima da barra de abas, no alcance do polegar
 *   (a barra de abas do iOS é só para seções, não para ações).
 * Fica sobre a lista (posição absoluta) e usa a fonte do sistema, como os controles nativos.
 */
export function NewRequestAction({ onPress }: NewRequestActionProps) {
  const styles = useStyles();
  const colors = useColors();
  const ios = Platform.OS === 'ios';
  // iOS 26: a barra de abas flutua sobre o conteúdo e não informa a altura. A área segura da
  // própria view (lida pelo SafeAreaView nativo) já inclui a barra, então o botão fica acima dela.
  const Wrap = ios ? SafeAreaView : View;
  return (
    <Wrap
      {...(ios ? { edges: ['bottom' as const] } : {})}
      style={ios ? styles.iosWrap : styles.fabWrap}
      pointerEvents="box-none"
    >
      <Pressable
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel="Nova solicitação"
        android_ripple={{ color: colors.primaryStrong }}
        style={({ pressed }) => [
          ios ? styles.iosButton : styles.fab,
          pressed && ios && styles.iosPressed,
        ]}
      >
        <Camera size={ios ? 22 : 24} color={colors.onPrimary} />
        <Text style={ios ? styles.iosLabel : styles.fabLabel}>
          {ios ? 'Nova solicitação' : 'Nova'}
        </Text>
      </Pressable>
    </Wrap>
  );
}

const useStyles = makeStyles((colors) => ({
  fabWrap: { position: 'absolute', right: 16, bottom: 16 },
  fab: {
    minHeight: 56,
    borderRadius: 16,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    backgroundColor: colors.primaryFill,
    // Elevação do FAB no Material (nível 3).
    elevation: 6,
    overflow: 'hidden',
  },
  fabLabel: { fontSize: 16, fontWeight: '500', color: colors.onPrimary },
  iosWrap: { position: 'absolute', left: 20, right: 20, bottom: 0, paddingBottom: 12 },
  iosButton: {
    minHeight: 52,
    borderRadius: 26,
    paddingHorizontal: 20,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    backgroundColor: colors.primaryFill,
  },
  iosPressed: { backgroundColor: colors.primaryStrong },
  iosLabel: { fontSize: 17, fontWeight: '600', color: colors.onPrimary },
}));
