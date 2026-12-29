import { Check } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import { fonts, radius, makeStyles, useColors } from './theme';

export interface ChoiceListProps {
  options: readonly { id: string; label: string }[];
  value: string | undefined;
  onChange: (id: string) => void;
  /** Nome do grupo para o leitor de tela (o rótulo do campo). */
  accessibilityLabel: string;
}

/**
 * Escolha única numa lista de opções: uma linha de pelo menos 48 por opção, com o círculo
 * marcado e o check na escolhida. Serve ao select do problema e ao campo de lista.
 */
export function ChoiceList({ options, value, onChange, accessibilityLabel }: ChoiceListProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View
      style={styles.list}
      accessibilityRole="radiogroup"
      accessibilityLabel={accessibilityLabel}
    >
      {options.map((option) => {
        const selected = option.id === value;
        return (
          <Pressable
            key={option.id}
            onPress={() => onChange(option.id)}
            accessibilityRole="radio"
            accessibilityState={{ selected, checked: selected }}
            accessibilityLabel={option.label}
            style={({ pressed }) => [
              styles.row,
              selected ? styles.selected : styles.idle,
              pressed && !selected && styles.pressed,
            ]}
          >
            <View style={[styles.radio, selected && styles.radioSelected]}>
              {selected ? <Check size={14} color={colors.onPrimary} strokeWidth={3} /> : null}
            </View>
            <Text style={[styles.label, selected && styles.labelSelected]}>{option.label}</Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  list: { gap: 8 },
  row: {
    minHeight: 52,
    borderRadius: radius.field,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 10,
    backgroundColor: colors.surface,
  },
  idle: { borderWidth: 1, borderColor: colors.borderInput },
  selected: { borderWidth: 2, borderColor: colors.primary, backgroundColor: colors.primarySoft },
  pressed: { backgroundColor: colors.bg },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    borderColor: colors.borderInput,
    alignItems: 'center',
    justifyContent: 'center',
  },
  radioSelected: { borderColor: colors.primary, backgroundColor: colors.primary },
  label: {
    flex: 1,
    fontFamily: fonts.bodyMedium,
    fontSize: 16,
    lineHeight: 22,
    color: colors.textPrimary,
  },
  labelSelected: { fontFamily: fonts.bodySemibold, color: colors.primary },
}));
