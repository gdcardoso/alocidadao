import { REJECT_REASON_MAX, REJECT_REASON_MIN } from '@alocidadao/shared';
import { useId, useState } from 'react';
import { Button } from '../ui/Button';
import { Dialog, DialogCancelButton } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import styles from './PointPanel.module.css';
import { rejectHelp } from './reject-help';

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
      ? 'Escreva o motivo para os cidadãos.'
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
          <p className={styles.dialogEffect} role={missing ? 'status' : undefined}>
            {/* Igual nos Impedimentos: recusar avisa os cidadãos e não tem volta. */}
            {missing ??
              `${
                effect ??
                (teamName
                  ? `A atividade de ${teamName} é cancelada, a ocorrência sai das filas e os cidadãos veem "Recusada".`
                  : 'A ocorrência sai das filas e os cidadãos veem "Recusada".')
              } Não dá para desfazer.`}
          </p>
          <DialogCancelButton />
          <Button
            variant="danger"
            size="sm"
            disabled={!valid || pending}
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
            Motivo para os cidadãos
          </label>
          <span className={styles.fieldHint}>obrigatório</span>
        </div>
        <textarea
          id={fieldId}
          className={fields.textarea}
          rows={4}
          maxLength={REJECT_REASON_MAX}
          value={reason}
          aria-describedby={helpId}
          onChange={(event) => setReason(event.target.value)}
        />
        <p id={helpId} className={styles.fieldHint}>
          {rejectHelp(count)}
        </p>
      </div>
    </Dialog>
  );
}
