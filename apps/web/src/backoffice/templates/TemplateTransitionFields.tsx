import {
  WORKFLOW_TRANSITION_ACTORS,
  WORKFLOW_TRANSITION_ACTOR_LABELS,
  WORKFLOW_TRANSITION_TRIGGERS,
  WORKFLOW_TRANSITION_TRIGGER_LABELS,
  type PanelTransitionKey,
  type WorkflowTemplateStep,
  type WorkflowTransitionActor,
  type WorkflowTransitionInput,
  type WorkflowTransitionTrigger,
} from '@alocidadao/shared';
import type { FieldContext } from '../../workflow/builder/FlowBuilder';
import type { FormItem } from '../workflows/editor-form';
import { FieldProblem } from '../workflows/FieldProblem';
import { REQUIREMENT_LABELS } from '../workflows/field-rules';
import { KeyInfo } from '../workflows/KeyInfo';
import { PanelActionField } from '../workflows/PanelActionField';
import { useFieldProblems } from '../workflows/use-field-problem';
import styles from '../workflows/WorkflowEditorPage.module.css';
import type { TemplateTransitionPatch } from './template-field-rules';

export interface TemplateTransitionFieldsProps {
  transition: FormItem<WorkflowTransitionInput>;
  steps: readonly FormItem<WorkflowTemplateStep>[];
  editable: boolean;
  context: FieldContext;
  onChange: (patch: TemplateTransitionPatch) => void;
  onPanelAction: (action: PanelTransitionKey | null) => void;
}

/** Campos da transição do modelo, no painel do montador. */
export function TemplateTransitionFields({
  transition: t,
  steps,
  editable,
  context,
  onChange,
  onPanelAction,
}: TemplateTransitionFieldsProps) {
  const { id, problem } = useFieldProblems(context);
  const label = problem('label');
  const from = problem('fromStepKey');
  const to = problem('toStepKey');

  const toggleActor = (actor: WorkflowTransitionActor) => {
    const next = t.allowedActors.includes(actor)
      ? t.allowedActors.filter((a) => a !== actor)
      : [...t.allowedActors, actor];
    if (next.length > 0) onChange({ allowedActors: next });
  };

  const stepOptions = steps.map((s) => (
    <option key={s.uid} value={s.key}>
      {s.name}
    </option>
  ));

  return (
    <>
      <div className={styles.rowGrid}>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-label`}>
            Rótulo
          </label>
          <input
            id={`${id}-label`}
            className={styles.smallInput}
            value={t.label}
            disabled={!editable}
            {...label.inputProps}
            onChange={(e) => onChange({ label: e.target.value })}
          />
          <FieldProblem id={label.problemId} message={label.message} />
        </div>
        <KeyInfo label="Chave interna" item={t} fixedWhen="ao publicar" />
        <PanelActionField
          id={`${id}-panel`}
          item={t}
          disabled={!editable}
          onChange={onPanelAction}
        />
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-from`}>
            Origem
          </label>
          <select
            id={`${id}-from`}
            className={styles.smallSelect}
            value={t.fromStepKey}
            disabled={!editable}
            {...from.inputProps}
            onChange={(e) => onChange({ fromStepKey: e.target.value })}
          >
            {stepOptions}
          </select>
          <FieldProblem id={from.problemId} message={from.message} />
        </div>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-to`}>
            Destino
          </label>
          <select
            id={`${id}-to`}
            className={styles.smallSelect}
            value={t.toStepKey}
            disabled={!editable}
            {...to.inputProps}
            onChange={(e) => onChange({ toStepKey: e.target.value })}
          >
            {stepOptions}
          </select>
          <FieldProblem id={to.problemId} message={to.message} />
        </div>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-trigger`}>
            Gatilho
          </label>
          <select
            id={`${id}-trigger`}
            className={styles.smallSelect}
            value={t.trigger}
            disabled={!editable}
            onChange={(e) => onChange({ trigger: e.target.value as WorkflowTransitionTrigger })}
          >
            {WORKFLOW_TRANSITION_TRIGGERS.map((tr) => (
              <option key={tr} value={tr}>
                {WORKFLOW_TRANSITION_TRIGGER_LABELS[tr]}
              </option>
            ))}
          </select>
        </div>
      </div>
      <fieldset className={styles.checkGroup}>
        <legend className={styles.fieldLabel}>Quem pode executar</legend>
        <div className={styles.checksRow}>
          {WORKFLOW_TRANSITION_ACTORS.map((actor) => (
            <label key={actor} className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={t.allowedActors.includes(actor)}
                disabled={!editable}
                onChange={() => toggleActor(actor)}
              />
              {WORKFLOW_TRANSITION_ACTOR_LABELS[actor]}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset className={styles.checkGroup}>
        <legend className={styles.fieldLabel}>Exigências na transição</legend>
        <div className={styles.checksRow}>
          {REQUIREMENT_LABELS.map((req) => (
            <label key={req.key} className={styles.checkLabel}>
              <input
                type="checkbox"
                checked={t.requirements[req.key]}
                disabled={!editable}
                onChange={() =>
                  onChange({
                    requirements: { ...t.requirements, [req.key]: !t.requirements[req.key] },
                  })
                }
              />
              {req.label}
            </label>
          ))}
        </div>
      </fieldset>
    </>
  );
}
