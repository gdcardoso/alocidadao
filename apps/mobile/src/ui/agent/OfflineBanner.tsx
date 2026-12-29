import { WifiOff, type LucideIcon } from 'lucide-react-native';
import { Text, View } from 'react-native';
import { fonts, space, makeStyles, useColors } from '../theme';
import { useAnnounce } from '../use-announce';

/**
 * Faixa offline da A1 (largura total, `warning-soft`): `wifi-off` 18 + texto 15/600. `icon`
 * troca o ícone (ex.: envios parados).
 */
export function OfflineBanner({ text, icon: Icon = WifiOff }: { text: string; icon?: LucideIcon }) {
  const styles = useStyles();
  const colors = useColors();
  useAnnounce(text);
  return (
    <View
      style={styles.banner}
      accessible
      accessibilityRole="alert"
      accessibilityLiveRegion="polite"
      accessibilityLabel={text}
    >
      <Icon size={18} color={colors.warning} />
      <Text style={styles.text}>{text}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  banner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    paddingVertical: 10,
    paddingHorizontal: space.gutter,
    backgroundColor: colors.warningSoft,
  },
  text: { flex: 1, fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.warningStrong },
}));
