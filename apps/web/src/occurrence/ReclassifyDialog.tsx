import {
  TRANSITION_REASON_MAX,
  type OccurrenceDetail,
  type OccurrenceWorkflow,
} from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { Dialog } from '../ui/Dialog';
import fields from '../ui/Field.module.css';
import styles from './WorkflowSection.module.css';
import { withTeam } from '../format/team';

export interface ReclassifyDialogProps {
  detail: OccurrenceDetail;
  /** Fluxo atual da ocorrência (null enquanto carrega ou sem fluxo): base do aviso de efeito. */
  workflow: OccurrenceWorkflow | null;
  pending: boolean;
  onCancel: () => void;
  onConfirm: (categoryId: string, reason: string | null) => void;
}

/** Diálogo para reclassificar a categoria da ocorrência. */
export function ReclassifyDialog({
  detail,
  workflow,
  pending,
  onCancel,
  onConfirm,
}: ReclassifyDialogProps) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const id = useId();
  const [categoryId, setCategoryId] = useState('');
  const [reason, setReason] = useState('');

  const optionsQuery = useQuery({
    queryKey: ['category-options', tenantId],
    queryFn: () => session.withAuth(() => api.panelCategoryOptions(tenantId)),
  });

  // Inativa não aceita reclassificar: fica fora da lista.
  const options = (optionsQuery.data?.items ?? []).filter(
    (c) => c.id !== detail.category.id && c.active,
  );
  const chosen = options.find((c) => c.id === categoryId);
  const effect = reclassifyEffect(chosen, workflow, detail.activeWorkOrder?.teamName ?? null);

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
        {/* O efeito da categoria escolhida, não um "se houver": em âmbar só quando algo se perde. */}
        {effect ? (
          <p
            className={effect.warning ? styles.reclassifyWarning : styles.reclassifyNote}
            role="status"
          >
            {effect.text}
          </p>
        ) : null}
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

/**
 * O que acontece ao trocar para `chosen`: mesmo fluxo, a ocorrência segue na etapa; outro
 * fluxo, recomeça na primeira etapa dele e a atividade da equipe (se houver) é cancelada.
 */
function reclassifyEffect(
  chosen: { name: string; workflowId: string | null; workflowName: string | null } | undefined,
  workflow: OccurrenceWorkflow | null,
  teamName: string | null,
): { text: string; warning: boolean } | null {
  if (!chosen) return null;
  if (!workflow || !chosen.workflowId) {
    return {
      text: `Se ${chosen.name} seguir outro fluxo, a ocorrência recomeça na primeira etapa dele${
        teamName ? ` e a atividade ${withTeam(teamName, 'de')} é cancelada` : ''
      }.`,
      warning: true,
    };
  }
  if (chosen.workflowId === workflow.workflowId) {
    return {
      text: `${chosen.name} segue o mesmo fluxo: a ocorrência continua em ${workflow.currentStep.name}${
        teamName ? `, ${withTeam(teamName, 'com')}` : ''
      }.`,
      warning: false,
    };
  }
  return {
    text: `${chosen.name} segue outro fluxo (${chosen.workflowName}): a ocorrência sai de ${
      workflow.currentStep.name
    } e recomeça na primeira etapa dele${teamName ? `, e a atividade ${withTeam(teamName, 'de')} é cancelada` : ''}.`,
    warning: true,
  };
}
