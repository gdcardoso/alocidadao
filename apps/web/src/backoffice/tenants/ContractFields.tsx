import { INCLUDED_USERS_MAX, PLANS, PLAN_LABELS } from '@alocidadao/shared';
import type { ContractFieldKey } from './contract-form';
import { DatePicker } from '../../ui/DatePicker';
import fields from '../../ui/Field.module.css';
import styles from './NewTenantPage.module.css';

export interface ContractFieldsValues {
  plan: (typeof PLANS)[number];
  included: string;
  startsOn: string;
  endsOn: string;
}

export interface ContractFieldsProps extends ContractFieldsValues {
  /** Prefixo dos ids; os erros ficam em `${idPrefix}-${campo}-error`. */
  idPrefix: string;
  errors: Partial<Record<ContractFieldKey, string>>;
  disabled?: boolean;
  onChange: (field: keyof ContractFieldsValues, value: string) => void;
}

/** Campos do contrato (plano, incluídos e vigência), usados no cadastro (P2) e na aba Contrato (P3). */
export function ContractFields({
  idPrefix,
  plan,
  included,
  startsOn,
  endsOn,
  errors,
  disabled = false,
  onChange,
}: ContractFieldsProps) {
  const described = (key: ContractFieldKey) => ({
    'aria-invalid': errors[key] !== undefined,
    'aria-describedby': errors[key] ? `${idPrefix}-${key}-error` : undefined,
  });
  const errorText = (key: ContractFieldKey) =>
    errors[key] ? (
      <p id={`${idPrefix}-${key}-error`} className={fields.error}>
        {errors[key]}
      </p>
    ) : null;

  return (
    <>
      <div className={styles.row}>
        <div className={`${fields.field} ${styles.grow}`}>
          <div className={fields.labelRow}>
            <label htmlFor={`${idPrefix}-plan`} className={fields.label}>
              Plano
            </label>
            <span className={fields.hint}>obrigatório</span>
          </div>
          <select
            id={`${idPrefix}-plan`}
            className={fields.input}
            value={plan}
            disabled={disabled}
            onChange={(event) => onChange('plan', event.target.value)}
          >
            {PLANS.map((item) => (
              <option key={item} value={item}>
                {PLAN_LABELS[item]}
              </option>
            ))}
          </select>
        </div>
        <div className={`${fields.field} ${styles.grow}`}>
          <div className={fields.labelRow}>
            <label htmlFor={`${idPrefix}-included`} className={fields.label}>
              Gestores e agentes incluídos
            </label>
            <span className={fields.hint}>obrigatório</span>
          </div>
          <input
            id={`${idPrefix}-included`}
            type="number"
            min={1}
            max={INCLUDED_USERS_MAX}
            className={fields.input}
            value={included}
            disabled={disabled}
            {...described('includedPanelUsers')}
            onChange={(event) => onChange('included', event.target.value)}
          />
          {errorText('includedPanelUsers')}
        </div>
      </div>
      <div className={styles.row}>
        <div className={`${fields.field} ${styles.grow}`}>
          <div className={fields.labelRow}>
            <label htmlFor={`${idPrefix}-starts`} className={fields.label}>
              Início da vigência
            </label>
            <span className={fields.hint}>obrigatório</span>
          </div>
          <DatePicker
            id={`${idPrefix}-starts`}
            label="Início da vigência"
            value={startsOn}
            disabled={disabled}
            {...described('startsOn')}
            onChange={(value) => onChange('startsOn', value)}
          />
          {errorText('startsOn')}
        </div>
        <div className={`${fields.field} ${styles.grow}`}>
          <div className={fields.labelRow}>
            <label htmlFor={`${idPrefix}-ends`} className={fields.label}>
              Fim da vigência
            </label>
            <span className={fields.hint}>opcional</span>
          </div>
          <DatePicker
            id={`${idPrefix}-ends`}
            label="Fim da vigência"
            value={endsOn}
            disabled={disabled}
            {...described('endsOn')}
            onChange={(value) => onChange('endsOn', value)}
          />
          {errorText('endsOn')}
        </div>
      </div>
    </>
  );
}
