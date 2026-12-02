import { TRANSITION_REASON_MAX, type OccurrenceDetail } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import styles from './WorkflowSection.module.css';

export interface ReclassifyDialogProps {
  detail: OccurrenceDetail;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (categoryId: string, reason: string | null) => void;
}

/** Diálogo para reclassificar a categoria da ocorrência. */
export function ReclassifyDialog({ detail, pending, onCancel, onConfirm }: ReclassifyDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const id = useId();
  const [categoryId, setCategoryId] = useState('');
  const [reason, setReason] = useState('');

  const optionsQuery = useQuery({
    queryKey: ['category-options', tenantId],
    queryFn: () => session.withAuth(() => api.panelCategoryOptions(tenantId)),
  });

  const options = (optionsQuery.data?.items ?? []).filter((c) => c.id !== detail.category.id);

  return (
    <Dialog
      title="Reclassificar ocorrência"
      subtitle={`Categoria atual: ${detail.category.name}`}
      onClose={onCancel}
      footer={
        <>
          <Button variant="secondary" size="sm" disabled={pending} onClick={onCancel}>
            Cancelar
          </Button>
          <Button
            size="sm"
            disabled={!categoryId || pending}
            onClick={() => onConfirm(categoryId, reason.trim() || null)}
          >
            Reclassificar
          </Button>
        </>
      }
    >
      <p className={styles.reclassifyWarning}>
        Se a nova categoria usar outro workflow, a atividade de campo ativa (se houver) será
        cancelada e a ocorrência recomeçará na etapa inicial do novo fluxo.
      </p>

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-cat`} className={fields.label}>
            Nova categoria
          </label>
          <span className={fields.hint}>obrigatório</span>
        </div>
        <select
          id={`${id}-cat`}
          className={fields.select}
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
        >
          <option value="">Selecione uma categoria…</option>
          {options.map((cat) => (
            <option key={cat.id} value={cat.id}>
              {cat.name}
            </option>
          ))}
        </select>
      </div>

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-reason`} className={fields.label}>
            Justificativa
          </label>
          <span className={fields.hint}>opcional</span>
        </div>
        <textarea
          id={`${id}-reason`}
          className={fields.textarea}
          rows={3}
          maxLength={TRANSITION_REASON_MAX}
          value={reason}
          placeholder="Explique por que a categoria foi alterada"
          onChange={(e) => setReason(e.target.value)}
        />
      </div>
    </Dialog>
  );
}
