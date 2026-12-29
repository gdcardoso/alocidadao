import { useState } from 'react';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import fields from '../../ui/Field.module.css';
import { catalogErrorMessage, refusalActivities, type CatalogItemKind } from './activity-errors';
import styles from './ActivitiesPage.module.css';

export interface DeleteItemDialogProps {
  kind: CatalogItemKind;
  /** "Excluir o problema “Buraco”?" */
  title: string;
  /** O efeito, lido antes de confirmar (RF-28). */
  effect: string;
  /** O que ainda usa o item, com o título da lista ("Usado em 3 atividades"). */
  impact?: { title: string; names: readonly string[] };
  /** Roda a exclusão; recusa da API fica no diálogo, com a lista que ela trouxe. */
  onConfirm: () => Promise<unknown>;
  onDone: () => void;
  onClose: () => void;
}

/**
 * Excluir é só ocultar (RF-27): o diálogo diz o efeito e lista o que ainda usa o item, no padrão
 * dos diálogos de recusa. Se a API recusar, a mensagem e a lista dela tomam o lugar.
 */
export function DeleteItemDialog({
  kind,
  title,
  effect,
  impact,
  onConfirm,
  onDone,
  onClose,
}: DeleteItemDialogProps) {
  const [pending, setPending] = useState(false);
  const [refusal, setRefusal] = useState<{ text: string; names: string[] } | null>(null);

  function confirm() {
    setPending(true);
    onConfirm().then(
      () => onDone(),
      (error: unknown) => {
        setPending(false);
        setRefusal({
          text: catalogErrorMessage(error, kind).text,
          names: refusalActivities(error),
        });
      },
    );
  }

  const list = refusal
    ? refusal.names.length > 0
      ? { title: 'Atividades que impedem a exclusão', names: refusal.names }
      : null
    : impact && impact.names.length > 0
      ? impact
      : null;

  return (
    <ConfirmDialog
      title={title}
      text={effect}
      confirmLabel="Excluir"
      tone="danger"
      pending={pending || refusal !== null}
      onConfirm={confirm}
      onClose={onClose}
    >
      {refusal ? (
        <p className={fields.error} role="alert" style={{ marginTop: 12 }}>
          {refusal.text}
        </p>
      ) : null}
      {list ? (
        <div className={styles.impact}>
          <p className={styles.impactTitle}>{list.title}</p>
          <ul>
            {list.names.map((name) => (
              <li key={name}>{name}</li>
            ))}
          </ul>
        </div>
      ) : null}
    </ConfirmDialog>
  );
}
