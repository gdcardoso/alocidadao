import { Text, type StyleProp, type TextStyle } from 'react-native';
import { useAnnounce } from './use-announce';

/**
 * Texto de aviso ou erro lido quando aparece ou muda, nos dois sistemas: região viva no Android
 * e anúncio no iOS. `alert` também marca o papel de alerta.
 */
export function LiveText({
  children,
  style,
  alert = false,
}: {
  children: string;
  style?: StyleProp<TextStyle>;
  alert?: boolean;
}) {
  useAnnounce(children);
  return (
    <Text
      style={style}
      accessibilityLiveRegion="polite"
      {...(alert ? { accessibilityRole: 'alert' as const } : {})}
    >
      {children}
    </Text>
  );
}
