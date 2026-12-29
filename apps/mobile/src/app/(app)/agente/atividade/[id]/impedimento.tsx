import {
  IMPEDIMENT_REASONS,
  IMPEDIMENT_REASON_LABELS,
  MAX_PHOTOS_PER_IMPEDIMENT,
} from '@alocidadao/shared';
import { useLocalSearchParams } from 'expo-router';
import { Camera, Send } from 'lucide-react-native';
import { Pressable, ScrollView, Text, View } from 'react-native';
import {
  MAX_IMPEDIMENT_NOTE,
  canSendImpediment,
  impedimentMissing,
} from '../../../../../agent/finish-form';
import { RESTORED_DRAFT_NOTE, useFinishScreen } from '../../../../../agent/use-finish-screen';
import { PhotoCapture } from '../../../../../components/photo-capture';
import { PrimaryButton } from '../../../../../ui/Button';
import { ConfirmDialog } from '../../../../../ui/ConfirmDialog';
import { Footer } from '../../../../../ui/Footer';
import { FormError } from '../../../../../ui/FormLayout';
import { ScreenHeader } from '../../../../../ui/ScreenHeader';
import { Screen } from '../../../../../ui/Screen';
import {
  InfoNote,
  NoteField,
  OfflineHint,
  SectionLabel,
  StorageNote,
} from '../../../../../ui/agent/FinishForm';
import { PhotoThumbs } from '../../../../../ui/agent/PhotoThumbs';
import { ReasonOption } from '../../../../../ui/agent/ReasonOption';
import { WorkOrderUnavailable } from '../../../../../ui/agent/WorkOrderUnavailable';
import { DISABLED_OPACITY, fonts, space, makeStyles, useColors } from '../../../../../ui/theme';
import { useKeyboardHeight } from '../../../../../ui/use-keyboard-height';

const TITLE = 'Não consigo resolver';

/** A4 · Não consigo resolver: relata o impedimento e a atividade volta ao gestor. */
export default function NaoConsigoResolver() {
  const styles = useStyles();
  const colors = useColors();
  const { id } = useLocalSearchParams<{ id: string }>();
  const form = useFinishScreen(id, { prefillNote: false });
  const keyboardHeight = useKeyboardHeight();
  const { detail, view } = form;

  // Sem a atividade, ou ela já não aceita a ação (enviada ao gestor): nada de formulário.
  if (!detail || !view || form.readOnly) {
    return (
      <Screen>
        <ScreenHeader title={TITLE} nav="close" onClose={form.close} />
        <WorkOrderUnavailable
          phase={form.readOnly ? 'gone' : form.state.phase}
          onBack={form.close}
          onRetry={() => void form.reload()}
          readOnlyNote={form.readOnly ? view?.readOnlyNote : null}
        />
      </Screen>
    );
  }

  const canSend = canSendImpediment({
    reason: form.reason,
    note: form.note,
    photos: form.photos,
  });

  const send = () => {
    if (!form.reason) return;
    void form.send('report_impediment', { note: form.note, impedimentReason: form.reason });
  };

  return (
    <Screen>
      <View style={[styles.flex, { paddingBottom: keyboardHeight }]}>
        <ScreenHeader
          title={TITLE}
          subtitle={`${detail.categoryName} · ${view.location.address}`}
          nav="close"
          onClose={form.close}
        />
        <ScrollView
          style={styles.flex}
          contentContainerStyle={styles.content}
          keyboardShouldPersistTaps="handled"
        >
          <View style={styles.section}>
            <SectionLabel label="Qual o motivo?" requirement="required" />
            <View
              style={styles.options}
              accessibilityRole="radiogroup"
              accessibilityLabel="Qual o motivo?"
            >
              {IMPEDIMENT_REASONS.map((reason) => (
                <ReasonOption
                  key={reason}
                  reason={reason}
                  label={IMPEDIMENT_REASON_LABELS[reason]}
                  selected={form.reason === reason}
                  onPress={() => form.setReason(reason)}
                />
              ))}
            </View>
          </View>
          <View style={styles.section}>
            <SectionLabel label="Detalhes" requirement="required" />
            <NoteField
              required
              value={form.note}
              onChangeText={form.setNote}
              maxLength={MAX_IMPEDIMENT_NOTE}
              placeholder="Ex.: o que impediu o serviço e o que é preciso para resolver"
              accessibilityLabel="Detalhes"
              editable={!form.sending}
            />
          </View>
          {form.restoredDraft ? <InfoNote text={RESTORED_DRAFT_NOTE} /> : null}
          {form.storageWarning ? <StorageNote text={form.storageWarning} /> : null}
          <View style={styles.section}>
            <SectionLabel label="Foto" requirement="optional" />
            {form.photos.length > 0 ? (
              <PhotoThumbs
                photos={form.photos}
                max={MAX_PHOTOS_PER_IMPEDIMENT}
                onRemove={form.removePhoto}
                disabled={form.sending || form.addingPhoto}
              />
            ) : null}
            {form.photos.length < MAX_PHOTOS_PER_IMPEDIMENT ? (
              <Pressable
                onPress={() => form.setCameraOpen(true)}
                disabled={form.sending || form.addingPhoto}
                accessibilityRole="button"
                accessibilityLabel="Tirar foto"
                accessibilityState={{ disabled: form.sending || form.addingPhoto }}
                style={({ pressed }) => [
                  styles.photoButton,
                  pressed && styles.photoButtonPressed,
                  (form.sending || form.addingPhoto) && styles.disabled,
                ]}
              >
                <Camera size={20} color={colors.primary} />
                <Text style={styles.photoButtonText}>Tirar foto</Text>
              </Pressable>
            ) : null}
          </View>
          <InfoNote text="A atividade volta para o gestor decidir o próximo passo. Os cidadãos não veem este motivo." />
        </ScrollView>
        <Footer>
          <FormError message={form.error} />
          <PrimaryButton
            label="Enviar ao gestor"
            icon={Send}
            variant="warning"
            onPress={send}
            disabled={!canSend || form.addingPhoto}
            accessibilityHint={
              impedimentMissing({ reason: form.reason, note: form.note }) ?? undefined
            }
            loading={form.sending}
          />
          <OfflineHint />
        </Footer>
      </View>
      <PhotoCapture
        visible={form.cameraOpen}
        onClose={() => form.setCameraOpen(false)}
        onCaptured={(photo) => void form.addPhoto(photo)}
      />
      <ConfirmDialog
        visible={form.confirmDiscard}
        title="Descartar o que você preencheu?"
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        destructive
        onConfirm={form.discard}
        onCancel={form.keepEditing}
      />
    </Screen>
  );
}

const useStyles = makeStyles((colors) => ({
  flex: { flex: 1 },
  // Pencil: padding 8/20/24/20, gap 24.
  content: {
    paddingTop: 8,
    paddingHorizontal: space.gutter,
    paddingBottom: 24,
    gap: space.section,
  },
  section: { gap: 12 },
  options: { gap: 12 },
  // Pencil: largura total, 56, raio 16, borda `border-input` 1.
  photoButton: {
    minHeight: 56,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: colors.borderInput,
    backgroundColor: colors.surface,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  photoButtonPressed: { backgroundColor: colors.primarySoft },
  disabled: { opacity: DISABLED_OPACITY },
  photoButtonText: { fontFamily: fonts.bodySemibold, fontSize: 16, color: colors.primary },
}));
