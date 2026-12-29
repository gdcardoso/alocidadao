import { ImageOff, Images } from 'lucide-react-native';
import { useState } from 'react';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { fonts, makeStyles, useColors } from './theme';

export interface PhotoStackProps {
  /** Primeira foto; sem ela, o espaço da foto fica em `photoEmpty`. */
  uri: string | null;
  count: number;
  onPress: () => void;
  /** Ex.: "Sua foto, 1 foto. Abrir galeria". */
  accessibilityLabel: string;
}

/**
 * Pilha de fotos do Pencil (170x162): dois fundos, a foto com borda branca e o contador.
 * Com uma foto só, sem pilha nem contador (não sugere fotos que não existem); a foto fica na
 * mesma posição para alinhar com uma pilha ao lado.
 */
export function PhotoStack({ uri, count, onPress, accessibilityLabel }: PhotoStackProps) {
  const styles = useStyles();
  const colors = useColors();
  // Sem rede, a URL assinada pode ter vencido: fica o fundo da pilha com `image-off`.
  const [failed, setFailed] = useState<string | null>(null);
  const broken = uri !== null && failed === uri;
  const many = count > 1;
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="imagebutton"
      accessibilityLabel={accessibilityLabel}
      style={styles.stack}
    >
      {many ? <View style={styles.back} /> : null}
      {many ? <View style={styles.middle} /> : null}
      <View style={styles.photo}>
        {uri && !broken ? (
          <Image
            source={{ uri }}
            style={styles.image}
            resizeMode="cover"
            onError={() => setFailed(uri)}
          />
        ) : null}
        {broken ? (
          <View style={styles.broken}>
            <ImageOff size={32} color={colors.textSecondary} />
          </View>
        ) : null}
        {many ? (
          <View style={styles.count}>
            <Images size={16} color={colors.onPrimary} />
            <Text style={styles.countText} maxFontSizeMultiplier={1.5}>
              {count}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  stack: { width: 170, height: 162 },
  back: {
    position: 'absolute',
    left: 16,
    top: 0,
    width: 138,
    height: 140,
    borderRadius: 16,
    backgroundColor: colors.photoStackBack,
  },
  middle: {
    position: 'absolute',
    left: 8,
    top: 6,
    width: 154,
    height: 140,
    borderRadius: 17,
    backgroundColor: colors.photoStackMiddle,
  },
  photo: {
    position: 'absolute',
    left: 0,
    top: 12,
    width: 170,
    height: 150,
    borderRadius: 18,
    borderWidth: 2,
    borderColor: colors.surface,
    backgroundColor: colors.photoEmpty,
    overflow: 'hidden',
  },
  image: { width: '100%', height: '100%' },
  broken: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center' },
  count: {
    position: 'absolute',
    right: 8,
    bottom: 8,
    minWidth: 62,
    height: 32,
    borderRadius: 16,
    backgroundColor: colors.photoGradientEnd,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    paddingHorizontal: 10,
  },
  countText: { fontFamily: fonts.bodySemibold, fontSize: 15, color: colors.onPrimary },
}));
