import {
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  WORKFLOW_STEP_TYPES,
  WORKFLOW_STEP_TYPE_LABELS,
  type RequestStatus,
  type StationRow,
  type WorkflowStepInput,
  type WorkflowStepType,
} from '@alocidadao/shared';
import type { FieldContext } from '../../workflow/builder/FlowBuilder';
import type { FormItem } from './editor-form';
import { FieldProblem } from './FieldProblem';
import type { StepFieldsPatch } from './field-rules';
import { KeyInfo } from './KeyInfo';
import { useFieldProblems } from './use-field-problem';
import styles from './WorkflowEditorPage.module.css';

const CATEGORY_STATION = '__category__';

export interface StepFieldsProps {
  step: FormItem<WorkflowStepInput>;
  stations: readonly StationRow[];
  /** Workflow padrão: a etapa pode usar a secretaria da categoria. */
  isDefault: boolean;
  editable: boolean;
  context: FieldContext;
  onRename: (name: string) => void;
  onChange: (patch: StepFieldsPatch) => void;
}

/** Campos da etapa do workflow da prefeitura, no painel do montador. */
export function StepFields({
  step,
  stations,
  isDefault,
  editable,
  context,
  onRename,
  onChange,
}: StepFieldsProps) {
  const { id, problem } = useFieldProblems(context);
  const needsStation = step.stepType === 'review' || step.stepType === 'field';
  const name = problem('name');
  const station = problem('departmentId');
  const sla = problem('slaDays');

  return (
    <>
      <div className={styles.rowGrid}>
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-name`}>
            Nome exibido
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
        <KeyInfo label="Chave interna" item={step} />
        <div>
          <label className={styles.fieldLabel} htmlFor={`${id}-type`}>
            Tipo de etapa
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
            Status público (cidadão)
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

        {needsStation ? (
          <div>
            <label className={styles.fieldLabel} htmlFor={`${id}-dept`}>
              Secretaria responsável
            </label>
            <select
              id={`${id}-dept`}
              className={styles.smallSelect}
              value={step.useCategoryDepartment ? CATEGORY_STATION : (step.departmentId ?? '')}
              disabled={!editable}
              {...station.inputProps}
              onChange={(e) =>
                onChange(
                  e.target.value === CATEGORY_STATION
                    ? { useCategoryDepartment: true, departmentId: null }
                    : { useCategoryDepartment: false, departmentId: e.target.value || null },
                )
              }
            >
              <option value="">Selecione uma secretaria...</option>
              {isDefault ? (
                <option value={CATEGORY_STATION}>Secretaria da categoria (dinâmica)</option>
              ) : null}
              {stations.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                  {s.kind === 'central' ? ' (Central)' : ''}
                  {!s.active ? ' (Inativo)' : ''}
                </option>
              ))}
            </select>
            <FieldProblem id={station.problemId} message={station.message} />
          </div>
        ) : null}

        {step.stepType !== 'final' ? (
          <div>
            <label className={styles.fieldLabel} htmlFor={`${id}-sla`}>
              Prazo da etapa (dias)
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
          Mostrar a secretaria ao cidadão no histórico do app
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
