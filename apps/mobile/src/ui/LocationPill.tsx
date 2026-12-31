import { MapPin } from 'lucide-react-native';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';
import type { LocationPhase } from '../citizen/new-request';
import { fonts, makeStyles, useColors } from './theme';

export interface LocationPillProps {
  phase: LocationPhase;
  /** Texto de `locationPillText`. */
  text: string;
  onRetry: () => void;
  /** Sem `onAdjust`, a pílula só mostra o local (passo 1: o ajuste é feito no formulário). */
  onAdjust?: () => void;
  /**
   * `inline`: no corpo da tela (passo 1). `over`: sobre a foto. `below`: abaixo da foto, com fonte
   * grande, onde o endereço sobre a foto era cortado (A7).
   */
  variant: 'inline' | 'over' | 'below';
}

/** Pílula do local da Nova: o endereço do ponto, com "Tentar de novo" sem GPS ou "Ajustar". */
export function LocationPill({ phase, text, onRetry, onAdjust, variant }: LocationPillProps) {
  const styles = useStyles();
  const colors = useColors();
  const wide = variant !== 'over';
  const action =
    phase === 'locating' ? (
      <ActivityIndicator size="small" color={colors.primary} />
    ) : phase === 'unavailable' ? (
      <Pressable
        onPress={onRetry}
        accessibilityRole="button"
        hitSlop={4}
        style={[styles.action, variant === 'below' && styles.actionBelow]}
      >
        <Text style={styles.actionText}>Tentar de novo</Text>
      </Pressable>
    ) : onAdjust ? (
      <Pressable
        onPress={onAdjust}
        accessibilityRole="button"
        accessibilityLabel="Ajustar local"
        hitSlop={4}
        style={[styles.action, variant === 'below' && styles.actionBelow]}
      >
        <Text style={styles.actionText}>Ajustar</Text>
      </Pressable>
    ) : null;
  return (
    <View style={[styles.pill, styles[variant]]}>
      <MapPin size={20} color={colors.primary} />
      <Text
        style={[styles.text, wide && styles.textWide]}
        accessibilityLiveRegion="polite"
        // Fora da foto, a pílula mostra o endereço inteiro (A7).
        numberOfLines={wide ? undefined : phase === 'unavailable' ? 4 : 2}
      >
        {text}
      </Text>
      {action}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  pill: {
    minHeight: 48,
    borderRadius: 24,
    backgroundColor: colors.glass,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingLeft: 14,
    paddingRight: 4,
    paddingVertical: 4,
  },
  over: { position: 'absolute', left: 12, right: 12, bottom: 12 },
  // Fonte grande: o botão desce para a linha de baixo, e o texto usa a largura toda (A7).
  below: {
    marginTop: -12,
    backgroundColor: colors.surface,
    paddingVertical: 8,
    paddingRight: 8,
    flexWrap: 'wrap',
    borderRadius: 16,
  },
  inline: {
    backgroundColor: colors.surface,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingVertical: 8,
    paddingRight: 8,
    flexWrap: 'wrap',
    borderRadius: 16,
  },
  textWide: { flexBasis: '80%', flexGrow: 1 },
  // Alinhado com o texto: o ícone (20) mais o espaço (8).
  actionBelow: { marginLeft: 28 },
  text: {
    flex: 1,
    fontFamily: fonts.bodySemibold,
    fontSize: 15,
    color: colors.textPrimary,
  },
  action: {
    minHeight: 40,
    borderRadius: 20,
    backgroundColor: colors.primarySoft,
    paddingHorizontal: 14,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionText: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.primary },
}));
