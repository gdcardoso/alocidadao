import { REJECT_REASON_MAX, REJECT_REASON_MIN } from '@alocidadao/shared';
import { useId, useState } from 'react';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import styles from './PointPanel.module.css';
import { rejectEffect, rejectHelp } from './reject-help';
import effectStyles from '../ui/Effect.module.css';
import { MissingNote } from '../ui/MissingNote';

/** O que o subtítulo precisa: a gaveta passa a ocorrência; a Revisão, o cabeçalho da atividade. */
export interface RejectSubject {
  category: { name: string };
  address: string | null;
  requestCount: number;
}

export interface RejectDialogProps {
  detail: RejectSubject;
  /** Equipe com atividade aberta: a recusa a cancela, e o efeito diz isso. */
  teamName?: string | null;
  /**
   * O efeito, quando a recusa parte de outro momento: na Revisão o serviço já foi feito, e
   * "a atividade é cancelada" dizia que o trabalho da equipe foi jogado fora sem dizer o quê.
   */
  effect?: string;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

function reportsLabel(count: number): string {
  return count === 1 ? '1 relato' : `${count} relatos`;
}

export function RejectDialog({
  detail,
  teamName = null,
  effect,
  pending,
  onCancel,
  onConfirm,
}: RejectDialogProps) {
  const fieldId = useId();
  const helpId = useId();
  const missingId = useId();
  const [reason, setReason] = useState('');
  const count = detail.requestCount;
  const subtitle = [detail.category.name, detail.address, reportsLabel(count)]
    .filter(Boolean)
    .join(' · ');
  const trimmed = reason.trim();
  const valid = trimmed.length >= REJECT_REASON_MIN;
  // Desativado, o rodapé diz o que falta; pronto, o efeito.
  const missing =
    trimmed === ''
      ? 'Escreva o motivo para quem relatou.'
      : !valid
        ? `Escreva pelo menos ${REJECT_REASON_MIN} caracteres no motivo.`
        : null;

  return (
    <Dialog
      title="Recusar ocorrência"
      subtitle={subtitle}
      onClose={onCancel}
      dirty={reason.trim() !== ''}
      footer={
        <>
          {/* O efeito desde o começo: quem abre a recusa vê o peso antes de escrever. */}
          <p className={effectStyles.effect}>
            {effect ? `${effect} Não dá para desfazer.` : rejectEffect(teamName, count)}
          </p>
          <DialogCancelButton />
          <Button
            variant="danger"
            size="sm"
            disabled={!valid || pending}
            aria-describedby={missing ? missingId : undefined}
            onClick={() => onConfirm(reason.trim())}
          >
            Recusar e avisar
          </Button>
        </>
      }
    >
      <div className={styles.field}>
        <div className={styles.fieldLabelRow}>
          <label htmlFor={fieldId} className={styles.fieldLabel}>
            Motivo para quem relatou
          </label>
          <span className={styles.fieldHint}>obrigatório</span>
        </div>
        <textarea
          id={fieldId}
          className={fields.textarea}
          rows={4}
          maxLength={REJECT_REASON_MAX}
          value={reason}
          // O que falta também é lido no campo: o botão desativado não recebe foco.
          aria-describedby={missing ? `${helpId} ${missingId}` : helpId}
          onChange={(event) => setReason(event.target.value)}
        />
        <p id={helpId} className={styles.fieldHint}>
          {rejectHelp(count)}
        </p>
        {/* O botão desativado diz o que falta, junto do campo. */}
        {missing ? <MissingNote id={missingId} text={missing} quiet={trimmed === ''} /> : null}
      </div>
    </Dialog>
  );
}
