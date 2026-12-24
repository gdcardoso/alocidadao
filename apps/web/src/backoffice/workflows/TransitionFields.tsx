import {
  WORKFLOW_TRANSITION_ACTORS,
  WORKFLOW_TRANSITION_ACTOR_LABELS,
  WORKFLOW_TRANSITION_TRIGGERS,
  WORKFLOW_TRANSITION_TRIGGER_LABELS,
  type PanelTransitionKey,
  type WorkflowStepInput,
  type WorkflowTransitionActor,
  type WorkflowTransitionInput,
  type WorkflowTransitionTrigger,
} from '@alocidadao/shared';
import type { FieldContext } from '../../workflow/builder/FlowBuilder';
import type { FormItem } from './editor-form';
import { FieldProblem } from './FieldProblem';
import { REQUIREMENT_LABELS, type TransitionFieldsPatch } from './field-rules';
import { KeyInfo } from './KeyInfo';
import { useFieldProblems } from './use-field-problem';
import { PanelActionField } from './PanelActionField';
import styles from './WorkflowEditorPage.module.css';

export interface TransitionFieldsProps {
  transition: FormItem<WorkflowTransitionInput>;
  steps: readonly FormItem<Pick<WorkflowStepInput, 'key' | 'name'>>[];
  editable: boolean;
  context: FieldContext;
  onChange: (patch: TransitionFieldsPatch) => void;
  onPanelAction: (action: PanelTransitionKey | null) => void;
}

/** Campos da transição do workflow da prefeitura, no painel do montador. */
export function TransitionFields({
  transition: t,
  steps,
  editable,
  context,
  onChange,
  onPanelAction,
}: TransitionFieldsProps) {
  const { id, problem } = useFieldProblems(context);
  const label = problem('label');
  const from = problem('fromStepKey');
  const to = problem('toStepKey');
  const auto = problem('autoAfterDays');

  const toggleActor = (actor: WorkflowTransitionActor) => {
    const next = t.allowedActors.includes(actor)
      ? t.allowedActors.filter((a) => a !== actor)
      : [...t.allowedActors, actor];
    if (next.length > 0) onChange({ allowedActors: next });
  };

  const stepOptions = steps.map((s) => (
    <option key={s.uid} value={s.key}>
      {s.name} ({s.key})
    </option>
  ));

  return (
    <>
      <div className={styles.rowGrid}>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-label`}>
            Rótulo do botão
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
        <KeyInfo label="Chave interna" item={t} />
        <PanelActionField
          id={`${id}-panel`}
          item={t}
          disabled={!editable}
          onChange={onPanelAction}
        />
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-from`}>
            Etapa origem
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
            Etapa destino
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
        {t.trigger === 'auto_timeout' ? (
          <div>
            <label className={styles.fieldLabel} htmlFor={`${id}-auto`}>
              Disparar após (dias)
            </label>
            <input
              id={`${id}-auto`}
              type="number"
              min={1}
              max={365}
              className={styles.smallInput}
              value={t.autoAfterDays ?? ''}
              disabled={!editable}
              {...auto.inputProps}
              onChange={(e) =>
                onChange({ autoAfterDays: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
            <FieldProblem id={auto.problemId} message={auto.message} />
          </div>
        ) : null}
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
          <label className={styles.checkLabel}>
            <input
              type="checkbox"
              checked={t.visibleToCitizen}
              disabled={!editable}
              onChange={(e) => onChange({ visibleToCitizen: e.target.checked })}
            />
            Comentário visível ao cidadão
          </label>
        </div>
      </fieldset>
    </>
  );
}
