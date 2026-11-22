import NativeSegmentedControl, {
  type SegmentedControlProps,
} from '@react-native-segmented-control/segmented-control';
import type { ComponentType } from 'react';
import { Check, type LucideIcon } from 'lucide-react-native';
import { Platform, Pressable, Text, View } from 'react-native';
import { makeStyles, useColors, useScheme } from './theme';

export interface Choice<K extends string> {
  key: K;
  label: string;
  /** Ícone do botão segmentado do Android (o do iOS não mostra ícone). */
  icon?: LucideIcon;
}

export interface ChoiceBarProps<K extends string> {
  choices: readonly Choice<K>[];
  value: K;
  onChange: (key: K) => void;
  /**
   * Só muda o Android: `filter` (chips de filtro do Material 3, ex.: Todas/Em andamento/
   * Concluídas) ou `segmented` (botões segmentados do Material 3, ex.: Lista/Mapa).
   */
  kind: 'filter' | 'segmented';
  accessibilityLabel?: string;
}

// Os tipos do pacote declaram um componente de classe antigo, que o JSX do React 19 não aceita;
// o componente em si funciona igual. A conversão mantém as props tipadas.
const SegmentedControl = NativeSegmentedControl as unknown as ComponentType<SegmentedControlProps>;

/**
 * Escolha única entre poucas opções, no padrão de cada sistema (etapa 1 do adaptive): o
 * controle segmentado nativo no iOS; chips de filtro ou botões segmentados do Material 3 no
 * Android, com o check na opção marcada.
 */
export function ChoiceBar<K extends string>(props: ChoiceBarProps<K>) {
  return Platform.OS === 'ios' ? <IosSegmented {...props} /> : <MaterialChoices {...props} />;
}

function IosSegmented<K extends string>({
  choices,
  value,
  onChange,
  accessibilityLabel,
}: ChoiceBarProps<K>) {
  const styles = useStyles();
  const scheme = useScheme();
  return (
    <SegmentedControl
      values={choices.map((c) => c.label)}
      selectedIndex={Math.max(
        0,
        choices.findIndex((c) => c.key === value),
      )}
      onChange={(e) => {
        const next = choices[e.nativeEvent.selectedSegmentIndex];
        if (next) onChange(next.key);
      }}
      appearance={scheme}
      accessibilityLabel={accessibilityLabel}
      style={styles.ios}
    />
  );
}

function MaterialChoices<K extends string>({
  choices,
  value,
  onChange,
  kind,
  accessibilityLabel,
}: ChoiceBarProps<K>) {
  const styles = useStyles();
  const colors = useColors();
  const segmented = kind === 'segmented';
  return (
    <View
      style={segmented ? styles.segmentedRow : styles.chipRow}
      accessibilityRole="tablist"
      accessibilityLabel={accessibilityLabel}
    >
      {choices.map((choice, index) => {
        const selected = choice.key === value;
        const Icon = selected ? Check : (choice.icon ?? null);
        const color = selected ? colors.textPrimary : colors.textSecondary;
        return (
          <Pressable
            key={choice.key}
            onPress={() => onChange(choice.key)}
            accessibilityRole="tab"
            accessibilityState={{ selected }}
            accessibilityLabel={choice.label}
            // Chip de 32 e segmento de 40: a área de toque chega a 48.
            hitSlop={segmented ? { top: 4, bottom: 4 } : { top: 8, bottom: 8 }}
            android_ripple={{ color: colors.primarySoft }}
            style={[
              segmented ? styles.segment : styles.chip,
              segmented && index > 0 && styles.segmentDivider,
              segmented && index === 0 && styles.segmentFirst,
              segmented && index === choices.length - 1 && styles.segmentLast,
              selected && styles.selected,
              !segmented && selected && styles.chipSelected,
            ]}
          >
            {Icon ? <Icon size={18} color={color} /> : null}
            <Text style={[styles.label, { color }]} numberOfLines={1}>
              {choice.label}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  ios: { minHeight: 36 },
  // Material 3, chip de filtro: 32 de altura, raio 8, contorno; marcado sem contorno.
  chipRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    minHeight: 32,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: colors.borderInput,
    paddingHorizontal: 12,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    overflow: 'hidden',
  },
  chipSelected: { borderColor: colors.primarySoft },
  // Material 3, botões segmentados: 40 de altura, cápsula, divisórias de 1.
  segmentedRow: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: colors.borderInput,
    borderRadius: 20,
    overflow: 'hidden',
  },
  segment: {
    flex: 1,
    minHeight: 40,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    paddingHorizontal: 12,
  },
  segmentDivider: { borderLeftWidth: 1, borderLeftColor: colors.borderInput },
  segmentFirst: { borderTopLeftRadius: 20, borderBottomLeftRadius: 20 },
  segmentLast: { borderTopRightRadius: 20, borderBottomRightRadius: 20 },
  selected: { backgroundColor: colors.primarySoft },
  label: { fontSize: 14, fontWeight: '500', flexShrink: 1 },
}));
