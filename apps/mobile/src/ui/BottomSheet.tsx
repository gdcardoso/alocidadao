import type { ReactNode } from 'react';
import { Modal, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { makeStyles } from './theme';

export interface BottomSheetProps {
  visible: boolean;
  /** Toque no fundo escurecido, arrasto da folha (iOS) ou botão Voltar do Android. */
  onClose: () => void;
  children: ReactNode;
}

/**
 * Painel que sobe de baixo (5b), no padrão de cada sistema (etapa 1 do adaptive):
 * - iOS: a folha nativa (`pageSheet`), que fecha arrastando para baixo.
 * - Android: o painel inferior do Material 3, com escurecimento, cantos superiores de 28 e a
 *   alça de 32x4.
 */
export function BottomSheet({ visible, onClose, children }: BottomSheetProps) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  if (Platform.OS === 'ios') {
    return (
      <Modal
        visible={visible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={onClose}
      >
        <ScrollView
          style={styles.iosSheet}
          contentContainerStyle={[styles.iosContent, { paddingBottom: 32 + insets.bottom }]}
        >
          {children}
        </ScrollView>
      </Modal>
    );
  }
  return (
    <Modal
      visible={visible}
      transparent
      animationType="slide"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={onClose}
    >
      <View style={styles.root}>
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="Fechar painel"
        />
        <View style={[styles.sheet, { paddingBottom: 32 + insets.bottom }]}>
          <View style={styles.handle} />
          <ScrollView contentContainerStyle={styles.content} bounces={false}>
            {children}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}

const useStyles = makeStyles((colors) => ({
  root: { flex: 1, justifyContent: 'flex-end', backgroundColor: colors.scrim },
  sheet: {
    maxHeight: '90%',
    backgroundColor: colors.surface,
    borderTopLeftRadius: 28,
    borderTopRightRadius: 28,
    paddingTop: 16,
    paddingHorizontal: 20,
    gap: 20,
  },
  // Alça do Material 3: 32x4.
  handle: {
    alignSelf: 'center',
    width: 32,
    height: 4,
    borderRadius: 2,
    backgroundColor: colors.sheetHandle,
  },
  content: { gap: 20 },
  iosSheet: { flex: 1, backgroundColor: colors.surface },
  iosContent: { paddingTop: 28, paddingHorizontal: 20, gap: 20 },
}));
