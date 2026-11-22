import { MapPin } from 'lucide-react-native';
import { Text, View } from 'react-native';
import { fonts, makeStyles, useColors } from './theme';

export interface CityChipProps {
  label: string;
}

/** Chip de cidade ("Você está em São Paulo"): só informação. */
export function CityChip({ label }: CityChipProps) {
  const styles = useStyles();
  const colors = useColors();
  return (
    <View style={styles.city}>
      <MapPin size={16} color={colors.primary} />
      <Text style={styles.cityText}>{label}</Text>
    </View>
  );
}

const useStyles = makeStyles((colors) => ({
  city: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: colors.border,
    backgroundColor: colors.surface,
    paddingVertical: 6,
    paddingHorizontal: 12,
  },
  cityText: {
    fontFamily: fonts.bodyMedium,
    fontSize: 14,
    color: colors.textPrimary,
    flexShrink: 1,
  },
}));
