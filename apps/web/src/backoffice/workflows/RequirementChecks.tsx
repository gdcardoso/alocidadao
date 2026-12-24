import {
  PANEL_TRANSITION_LABELS,
  type TransitionRequirements,
  type WorkflowTransitionInput,
} from '@alocidadao/shared';
import { useId } from 'react';
import { panelActionOf, type FormItem } from './editor-form';
import { REQUIREMENT_LABELS } from './field-rules';
import styles from './WorkflowEditorPage.module.css';

interface RequirementChecksProps {
  transition: FormItem<WorkflowTransitionInput>;
  editable: boolean;
  onChange: (requirements: TransitionRequirements) => void;
}

/**
 * Caixas das exigências da transição. Ligada a um botão próprio do painel (Atribuir equipe,
 * Recusar…), a transição não pode exigir foto: aquela tela não pede foto e a exigência seria
 * ignorada (#11, BUG-02). Já marcada, a caixa continua desmarcável.
 */
export function RequirementChecks({ transition: t, editable, onChange }: RequirementChecksProps) {
  const photoHintId = useId();
  const panelAction = t.trigger === 'manual' ? panelActionOf(t) : null;
  return (
    <>
      {REQUIREMENT_LABELS.map((req) => {
        const photoBlocked = req.key === 'photo' && panelAction !== null;
        return (
          <label key={req.key} className={styles.checkLabel}>
            <input
              type="checkbox"
              checked={t.requirements[req.key]}
              disabled={!editable || (photoBlocked && !t.requirements.photo)}
              aria-describedby={photoBlocked ? photoHintId : undefined}
              onChange={() => onChange({ ...t.requirements, [req.key]: !t.requirements[req.key] })}
            />
            {req.label}
          </label>
        );
      })}
      {panelAction ? (
        <span id={photoHintId} className={styles.keyHint}>
          Sem foto: o botão {PANEL_TRANSITION_LABELS[panelAction]} do painel não pede foto.
        </span>
      ) : null}
    </>
  );
}
