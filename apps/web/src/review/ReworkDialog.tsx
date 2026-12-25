import {
  REWORK_MESSAGE_MAX,
  REWORK_MESSAGE_MIN,
  REWORK_REASONS,
  REWORK_REASON_LABELS,
  type ReviewDetail,
  type ReworkBody,
  type ReworkReason,
} from '@alocidadao/shared';
import { Camera, MapPin, PencilLine, Undo2 } from 'lucide-react';
import { useId, useState } from 'react';
import type { ReactNode } from 'react';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import { reworkEffect } from '../occurrence/effect-text';
import { PhotoToggle } from './PhotoToggle';
import fields from '../ui/Field.module.css';
import styles from './ReworkDialog.module.css';
import effectStyles from '../ui/Effect.module.css';
import { MissingNote } from '../ui/MissingNote';

const REASON_ICONS: Record<ReworkReason, ReactNode> = {
  new_photos: <Camera size={18} aria-hidden="true" />,
  new_note: <PencilLine size={18} aria-hidden="true" />,
  return_to_site: <MapPin size={18} aria-hidden="true" />,
};

export interface ReworkDialogProps {
  review: ReviewDetail;
  /** Motivos que já vêm marcados (o aviso de "sem foto" abre com "Tirar novas fotos"). */
  initialReasons?: readonly ReworkReason[];
  pending: boolean;
  onCancel: () => void;
  onConfirm: (body: ReworkBody) => void;
}

/** W3b · Devolver ao agente. */
export function ReworkDialog({
  review,
  initialReasons = [],
  pending,
  onCancel,
  onConfirm,
}: ReworkDialogProps) {
  const messageId = useId();
  const missingId = useId();
  const [reasons, setReasons] = useState<ReworkReason[]>(() => [...initialReasons]);
  const [discarded, setDiscarded] = useState<string[]>([]);
  const [message, setMessage] = useState('');
  const trimmed = message.trim();
  const valid =
    reasons.length > 0 &&
    trimmed.length >= REWORK_MESSAGE_MIN &&
    trimmed.length <= REWORK_MESSAGE_MAX;
  // O que falta, na ordem do formulário, sob o campo que resolve; o rodapé diz o efeito.
  const missing =
    reasons.length === 0
      ? 'Marque o que precisa ajustar.'
      : trimmed === ''
        ? 'Escreva a mensagem para o agente.'
        : trimmed.length < REWORK_MESSAGE_MIN
          ? `Escreva pelo menos ${REWORK_MESSAGE_MIN} caracteres na mensagem.`
          : null;
  // O que se perde ao fechar: o texto, e também os motivos marcados (além dos que já vieram
  // marcados pelo atalho) e as fotos marcadas para descarte. Esc, o `x` e Cancelar perguntam.
  const written = message.trim() !== '';
  const marked =
    discarded.length > 0 ||
    reasons.length !== initialReasons.length ||
    reasons.some((reason) => !initialReasons.includes(reason));
  const subtitle = [review.agentName, review.categoryName, review.address]
    .filter(Boolean)
    .join(' · ');

  function toggleReason(reason: ReworkReason, on: boolean) {
    setReasons((current) =>
      on ? [...current, reason] : current.filter((item) => item !== reason),
    );
  }

  function submit() {
    onConfirm({
      reasons: REWORK_REASONS.filter((reason) => reasons.includes(reason)),
      discardedPhotoIds: review.pendingPhotos
        .map((photo) => photo.id)
        .filter((id) => discarded.includes(id)),
      message: trimmed,
    });
  }

  return (
    <Dialog
      title="Devolver ao agente"
      subtitle={subtitle}
      onClose={onCancel}
      dirty={written || marked}
      discard={
        written ? undefined : { question: 'Descartar o que você marcou?', keep: 'Continuar' }
      }
      footer={
        <>
          {/* O efeito desde a abertura, igual ao ajuste da gaveta (equipe e concordância). */}
          <p className={effectStyles.effect} aria-live="polite">
            {reworkEffect({
              teamName: review.teamName,
              agentName: review.agentName,
              count: review.activeRequestCount,
            })}
          </p>
          <DialogCancelButton />
          <Button
            size="sm"
            icon={<Undo2 size={16} aria-hidden="true" />}
            disabled={!valid || pending}
            aria-describedby={missing ? missingId : undefined}
            onClick={submit}
          >
            Devolver
          </Button>
        </>
      }
    >
      <fieldset
        className={styles.section}
        aria-describedby={reasons.length === 0 ? missingId : undefined}
      >
        <legend className={styles.legend}>
          <span className={styles.label}>O que precisa ajustar?</span>
          <span className={styles.hint}>marque um ou mais</span>
        </legend>
        {REWORK_REASONS.map((reason) => {
          const checked = reasons.includes(reason);
          return (
            <label key={reason} className={styles.reason} data-checked={checked}>
              <input
                type="checkbox"
                checked={checked}
                onChange={(event) => toggleReason(reason, event.target.checked)}
              />
              {REASON_ICONS[reason]}
              {REWORK_REASON_LABELS[reason]}
            </label>
          );
        })}
        {reasons.length === 0 && missing ? (
          <MissingNote id={missingId} text={missing} quiet />
        ) : null}
      </fieldset>

      {review.pendingPhotos.length > 0 ? (
        <div className={styles.section}>
          <div className={styles.legend}>
            <span className={styles.label}>Fotos que não servem</span>
            <span className={styles.hint}>serão descartadas</span>
          </div>
          <div className={styles.photos}>
            {review.pendingPhotos.map((photo, index) => (
              <PhotoToggle
                key={photo.id}
                variant="discard"
                url={photo.url}
                label={`Descartar foto ${index + 1}`}
                checked={discarded.includes(photo.id)}
                onChange={(on) =>
                  setDiscarded((current) =>
                    on ? [...current, photo.id] : current.filter((id) => id !== photo.id),
                  )
                }
              />
            ))}
          </div>
        </div>
      ) : null}

      <div className={styles.section}>
        <div className={styles.legend}>
          <label htmlFor={messageId} className={styles.label}>
            Mensagem para o agente
          </label>
          <span className={styles.hint}>obrigatório</span>
        </div>
        <textarea
          id={messageId}
          className={fields.textarea}
          rows={3}
          maxLength={REWORK_MESSAGE_MAX}
          value={message}
          aria-describedby={reasons.length > 0 && missing ? missingId : undefined}
          onChange={(event) => setMessage(event.target.value)}
        />
        {reasons.length > 0 && missing ? (
          <MissingNote id={missingId} text={missing} quiet={trimmed === ''} />
        ) : null}
      </div>
    </Dialog>
  );
}
