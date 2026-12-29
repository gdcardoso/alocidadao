import { MapPinCheck, MapPinOff, MapPinX } from 'lucide-react-native';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import type { LocationBandView } from '../../agent/finish-form';
import { fonts, useColors, type ColorToken } from '../theme';
import { useAnnounce } from '../use-announce';

const TONES = {
  success: { bg: 'successSoft', icon: 'success', text: 'success' },
  warning: { bg: 'warningSoft', icon: 'warning', text: 'warningStrong' },
  neutral: { bg: 'openNotice', icon: 'textSecondary', text: 'textSecondary' },
} as const satisfies Record<string, Record<'bg' | 'icon' | 'text', ColorToken>>;

const ICONS = { 'map-pin-check': MapPinCheck, 'map-pin-x': MapPinX, 'map-pin-off': MapPinOff };

/**
 * Faixa de local da A3 (raio 16, padding 14, gap 10): no local em `success-soft`; longe ou
 * sem posição em `warning-soft`; lendo a posição, neutra com o indicador.
 */
export function LocationBand({ view }: { view: LocationBandView }) {
  const colors = useColors();
  const t = TONES[view.tone];
  const tone = { bg: colors[t.bg], icon: colors[t.icon], text: colors[t.text] };
  const Icon = view.icon === 'loading' ? null : ICONS[view.icon];
  useAnnounce(view.text);
  return (
    <View
      style={[styles.band, { backgroundColor: tone.bg }]}
      accessible
      accessibilityRole="text"
      accessibilityLiveRegion="polite"
    >
      {Icon ? (
        <Icon size={20} color={tone.icon} />
      ) : (
        <ActivityIndicator size="small" color={tone.icon} style={styles.spinner} />
      )}
      <Text style={[styles.text, { color: tone.text }]}>{view.text}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  band: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    padding: 14,
    borderRadius: 16,
  },
  spinner: { width: 20, height: 20 },
  text: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 15, lineHeight: 20 },
});
