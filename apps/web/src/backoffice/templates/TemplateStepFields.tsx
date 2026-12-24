import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  WORKFLOW_STEP_TYPES,
  WORKFLOW_STEP_TYPE_LABELS,
  type RequestStatus,
  type WorkflowStepType,
  type WorkflowTemplateStep,
} from '@alocidadao/shared';
import type { FieldContext } from '../../workflow/builder/FlowBuilder';
import type { FormItem } from '../workflows/editor-form';
import { FieldProblem } from '../workflows/FieldProblem';
import { KeyInfo } from '../workflows/KeyInfo';
import { useFieldProblems } from '../workflows/use-field-problem';
import styles from '../workflows/WorkflowEditorPage.module.css';
import type { TemplateStepPatch } from './template-field-rules';

export interface TemplateStepFieldsProps {
  step: FormItem<WorkflowTemplateStep>;
  editable: boolean;
  context: FieldContext;
  onRename: (name: string) => void;
  onChange: (patch: TemplateStepPatch) => void;
}

/** Campos da etapa do modelo, no painel do montador: a secretaria é indicada pelo papel (nome). */
export function TemplateStepFields({
  step,
  editable,
  context,
  onRename,
  onChange,
}: TemplateStepFieldsProps) {
  const { id, problem } = useFieldProblems(context);
  const needsRole = step.stepType === 'review' || step.stepType === 'field';
  const name = problem('name');
  const role = problem('stationRole');
  const sla = problem('slaDays');

  return (
    <>
      <div className={styles.rowGrid}>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-name`}>
            Nome
          </label>
          <input
            id={`${id}-name`}
            className={styles.smallInput}
            value={step.name}
            disabled={!editable}
            {...name.inputProps}
            onChange={(e) => onRename(e.target.value)}
          />
          <FieldProblem id={name.problemId} message={name.message} />
        </div>
        <KeyInfo label="Chave interna" item={step} fixedWhen="ao publicar" />
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-type`}>
            Tipo
          </label>
          <select
            id={`${id}-type`}
            className={styles.smallSelect}
            value={step.stepType}
            disabled={!editable}
            onChange={(e) => onChange({ stepType: e.target.value as WorkflowStepType })}
          >
            {WORKFLOW_STEP_TYPES.map((t) => (
              <option key={t} value={t}>
                {WORKFLOW_STEP_TYPE_LABELS[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-status`}>
            Status público
          </label>
          <select
            id={`${id}-status`}
            className={styles.smallSelect}
            value={step.publicStatus}
            disabled={!editable}
            onChange={(e) => onChange({ publicStatus: e.target.value as RequestStatus })}
          >
            {REQUEST_STATUSES.map((st) => (
              <option key={st} value={st}>
                {REQUEST_STATUS_LABELS[st]}
              </option>
            ))}
          </select>
        </div>
        {needsRole ? (
          <div>
            <label className={styles.fieldLabel} htmlFor={`${id}-role`}>
              Papel da secretaria (ex.: Obras)
            </label>
            <input
              id={`${id}-role`}
              className={styles.smallInput}
              value={step.stationRole ?? ''}
              disabled={!editable}
              placeholder="Ex.: Central, Obras, Vistoria"
              {...role.inputProps}
              onChange={(e) => onChange({ stationRole: e.target.value || null })}
            />
            <FieldProblem id={role.problemId} message={role.message} />
          </div>
        ) : null}
        {step.stepType !== 'final' ? (
          <div>
            <label className={styles.fieldLabel} htmlFor={`${id}-sla`}>
              Prazo (dias)
            </label>
            <input
              id={`${id}-sla`}
              type="number"
              min={1}
              max={365}
              className={styles.smallInput}
              value={step.slaDays ?? ''}
              disabled={!editable}
              {...sla.inputProps}
              onChange={(e) =>
                onChange({ slaDays: e.target.value === '' ? null : Number(e.target.value) })
              }
            />
            <FieldProblem id={sla.problemId} message={sla.message} />
          </div>
        ) : null}
      </div>
      <div className={styles.checksRow}>
        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={step.isInitial}
            // A etapa inicial é uma só: marcar aqui tira a marca da outra; desmarcar não vale.
            disabled={!editable || step.isInitial}
            aria-describedby={`${id}-initial-help`}
            onChange={() => onChange({ isInitial: true })}
          />
          Etapa inicial
        </label>
        <span id={`${id}-initial-help`} className={styles.keyHint}>
          {initialHelp(step.isInitial, editable)}
        </span>
        <label className={styles.checkLabel}>
          <input
            type="checkbox"
            checked={step.visibleToCitizen}
            disabled={!editable}
            onChange={(e) => onChange({ visibleToCitizen: e.target.checked })}
          />
          Visível ao cidadão
        </label>
      </div>
    </>
  );
}

/** Apoio da "Etapa inicial": a regra de troca só aparece para quem pode editar. */
function initialHelp(isInitial: boolean, editable: boolean) {
  if (!editable) return isInitial ? 'O fluxo começa aqui.' : 'Não é a etapa inicial.';
  return isInitial
    ? 'O fluxo começa aqui. Para trocar, marque outra etapa como inicial.'
    : 'Marcar aqui tira a marca da etapa inicial atual.';
}
