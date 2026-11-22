import { useEffect, useRef } from 'react';
import { ActivityIndicator, Alert, Modal, Platform, Pressable, Text, View } from 'react-native';
import { makeStyles, useColors } from './theme';

export interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  /** Ação destrutiva: confirmar em vermelho (`destructive` no iOS, `danger` no Android). */
  destructive?: boolean;
  /** A ação confirmada ainda está rodando. */
  loading?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

/**
 * Confirmação (cancelar, excluir, sair, descartar) no padrão de cada sistema (etapa 1 do
 * adaptive). A API é declarativa: o diálogo aparece enquanto `visible` for `true`.
 * - iOS: o alerta nativo. Ele fecha ao tocar num botão, então o `loading` vira um indicador
 *   sobre a tela enquanto a ação roda.
 * - Android: o diálogo do Material 3 (o tema nativo do app ainda é o AppCompat, cujo diálogo
 *   é o antigo), com o `loading` no próprio botão.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  return Platform.OS === 'ios' ? <IosAlert {...props} /> : <MaterialDialog {...props} />;
}

function IosAlert({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const styles = useStyles();
  const colors = useColors();
  // As funções mais recentes, para o alerta (aberto uma vez) não chamar versões antigas.
  const handlers = useRef({ onConfirm, onCancel });
  useEffect(() => {
    handlers.current = { onConfirm, onCancel };
  });
  // Abre uma vez por `visible`: a tela pode manter `visible` enquanto a ação roda.
  const shown = useRef(false);

  useEffect(() => {
    if (!visible) {
      shown.current = false;
      return;
    }
    if (shown.current) return;
    shown.current = true;
    Alert.alert(title, message, [
      { text: cancelLabel, style: 'cancel', onPress: () => handlers.current.onCancel() },
      {
        text: confirmLabel,
        style: destructive ? 'destructive' : 'default',
        onPress: () => handlers.current.onConfirm(),
      },
    ]);
  }, [visible, title, message, confirmLabel, cancelLabel, destructive]);

  return (
    <Modal visible={visible && loading} transparent animationType="fade">
      <View style={styles.busy} accessibilityViewIsModal>
        <ActivityIndicator size="large" color={colors.onPrimary} accessibilityLabel="Aguarde" />
      </View>
    </Modal>
  );
}

function MaterialDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive = false,
  loading = false,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const styles = useStyles();
  const colors = useColors();
  const confirmColor = destructive ? colors.danger : colors.primary;
  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      statusBarTranslucent
      navigationBarTranslucent
      onRequestClose={loading ? () => undefined : onCancel}
    >
      <View style={styles.root}>
        {/* Toque fora fecha, como o diálogo do Material. */}
        <Pressable
          style={styles.backdrop}
          onPress={loading ? undefined : onCancel}
          accessible={false}
        />
        <View style={styles.card} accessibilityViewIsModal>
          <Text style={styles.title} accessibilityRole="header">
            {title}
          </Text>
          {message ? <Text style={styles.message}>{message}</Text> : null}
          <View style={styles.actions}>
            <DialogAction
              label={cancelLabel}
              color={colors.primary}
              disabled={loading}
              onPress={onCancel}
            />
            <DialogAction
              label={confirmLabel}
              color={confirmColor}
              loading={loading}
              onPress={onConfirm}
            />
          </View>
        </View>
      </View>
    </Modal>
  );
}

/** Botão de texto do diálogo: 40 de altura visível, 48 de área de toque. */
function DialogAction({
  label,
  color,
  loading = false,
  disabled = false,
  onPress,
}: {
  label: string;
  color: string;
  loading?: boolean;
  disabled?: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled || loading}
      accessibilityRole="button"
      accessibilityState={{ disabled: disabled || loading, busy: loading }}
      hitSlop={4}
      android_ripple={{ color: `${color}33` }}
      style={[styles.action, disabled && styles.disabled]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={color} accessibilityLabel={label} />
      ) : (
        <Text style={[styles.actionLabel, { color }]}>{label}</Text>
      )}
    </Pressable>
  );
}

const useStyles = makeStyles((colors) => ({
  busy: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: colors.scrim,
  },
  root: { flex: 1, justifyContent: 'center', padding: 24, backgroundColor: colors.scrim },
  backdrop: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 },
  // Material 3: raio 28, padding 24, título "headline small" (24) e corpo (16).
  card: {
    alignSelf: 'center',
    width: '100%',
    maxWidth: 560,
    backgroundColor: colors.surface,
    borderRadius: 28,
    paddingTop: 24,
    paddingHorizontal: 24,
    paddingBottom: 20,
    gap: 16,
  },
  title: { fontSize: 24, color: colors.textPrimary },
  message: { fontSize: 16, lineHeight: 22, color: colors.textSecondary },
  actions: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: 8,
    marginTop: 8,
  },
  action: {
    minHeight: 40,
    minWidth: 64,
    paddingHorizontal: 12,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  actionLabel: { fontSize: 15, fontWeight: '500' },
  disabled: { opacity: 0.45 },
}));
