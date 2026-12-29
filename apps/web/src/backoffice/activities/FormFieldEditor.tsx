import {
  FIELD_HELP_MAX,
  FIELD_LABEL_MAX,
  FORM_FIELD_TYPE_LABELS,
  PROBLEM_NAME_MAX,
  SELECT_OPTIONS_MAX,
  SELECT_OPTIONS_MIN,
  TEXT_FIELD_MAX,
  type FormField,
} from '@alocidadao/shared';
import { Plus } from 'lucide-react';
import { Button } from '../../ui/Button';
import fields from '../../ui/Field.module.css';
import { Switch } from '../../ui/Switch';
import { moveItem, newOption } from './catalog-rules';
import styles from './EditorPage.module.css';
import { ReorderButtons } from './ReorderButtons';

export interface FormFieldEditorProps {
  field: FormField;
  index: number;
  count: number;
  onChange: (field: FormField) => void;
  onMove: (delta: -1 | 1) => void;
  onRemove: () => void;
  disabled?: boolean;
}

const LABEL_TEXT: Record<FormField['type'], { label: string; placeholder: string }> = {
  yes_no: { label: 'Pergunta', placeholder: 'Ex.: Há risco de acidente?' },
  text: { label: 'Rótulo', placeholder: 'Ex.: Ponto de referência' },
  number: { label: 'Rótulo', placeholder: 'Ex.: Quantidade de postes' },
  select: { label: 'Pergunta', placeholder: 'Ex.: Tamanho do buraco' },
  checkbox: { label: 'Texto do aceite', placeholder: 'Ex.: Li e concordo com as regras' },
  link: { label: 'Rótulo do botão', placeholder: 'Ex.: Emitir segunda via' },
};

/** Número digitado: vazio é "sem limite"; texto que não é número, idem. */
function parseNumber(raw: string): number | undefined {
  if (raw.trim() === '') return undefined;
  const value = Number(raw.replace(',', '.'));
  return Number.isFinite(value) ? value : undefined;
}

/** Um campo extra do formulário (RF-18), com os ajustes do tipo dele. */
export function FormFieldEditor({
  field,
  index,
  count,
  onChange,
  onMove,
  onRemove,
  disabled,
}: FormFieldEditorProps) {
  const id = `field-${field.id}`;
  const text = LABEL_TEXT[field.type];
  const name = field.label.trim() || `Campo ${index + 1}`;

  return (
    <li className={styles.fieldCard} id={id} aria-labelledby={`${id}-title`}>
      <div className={styles.fieldCardHead}>
        <span id={`${id}-title`} className={styles.fieldType}>
          {index + 1}. {FORM_FIELD_TYPE_LABELS[field.type]}
        </span>
        <ReorderButtons
          name={name}
          index={index}
          count={count}
          onMove={onMove}
          onRemove={onRemove}
          removeLabel="Remover o campo"
          disabled={disabled}
        />
      </div>

      <div className={fields.field}>
        <label htmlFor={`${id}-label`} className={fields.label}>
          {text.label}
        </label>
        <input
          id={`${id}-label`}
          className={fields.input}
          value={field.label}
          maxLength={FIELD_LABEL_MAX}
          placeholder={text.placeholder}
          onChange={(event) => onChange({ ...field, label: event.target.value })}
        />
        {field.type === 'link' ? (
          <p className={fields.help}>
            A URL é de cada prefeitura: ela é cadastrada na aba Atividades da prefeitura. Sem URL, o
            botão não aparece.
          </p>
        ) : null}
      </div>

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-help`} className={fields.label}>
            Texto de ajuda
          </label>
          <span className={fields.hint}>opcional</span>
        </div>
        <input
          id={`${id}-help`}
          className={fields.input}
          value={field.help ?? ''}
          maxLength={FIELD_HELP_MAX}
          onChange={(event) =>
            onChange({ ...field, help: event.target.value === '' ? undefined : event.target.value })
          }
        />
      </div>

      {field.type === 'link' ? null : (
        <div className={styles.inline}>
          <Switch
            checked={field.required}
            label="Obrigatório"
            disabled={disabled}
            onChange={(required) => onChange({ ...field, required })}
          />
          <span aria-hidden="true">Obrigatório</span>
        </div>
      )}

      {field.type === 'yes_no' ? (
        <div className={styles.inline}>
          <Switch
            checked={field.riskOnYes}
            label="“Sim” indica risco"
            disabled={disabled}
            onChange={(riskOnYes) => onChange({ ...field, riskOnYes })}
          />
          <span aria-hidden="true">“Sim” indica risco</span>
        </div>
      ) : null}

      {field.type === 'text' ? (
        <div className={`${fields.field} ${styles.narrow}`} style={{ maxWidth: 200 }}>
          <label htmlFor={`${id}-max`} className={fields.label}>
            Máximo de letras
          </label>
          <input
            id={`${id}-max`}
            className={fields.input}
            type="number"
            min={1}
            max={TEXT_FIELD_MAX}
            value={field.maxLength}
            onChange={(event) => {
              const value = parseNumber(event.target.value);
              if (value === undefined) return;
              onChange({
                ...field,
                maxLength: Math.min(TEXT_FIELD_MAX, Math.max(1, Math.round(value))),
              });
            }}
          />
        </div>
      ) : null}

      {field.type === 'number' ? (
        <>
          <div className={styles.row}>
            {(['min', 'max'] as const).map((which) => (
              <div key={which} className={fields.field}>
                <div className={fields.labelRow}>
                  <label htmlFor={`${id}-${which}`} className={fields.label}>
                    {which === 'min' ? 'Mínimo' : 'Máximo'}
                  </label>
                  <span className={fields.hint}>opcional</span>
                </div>
                <input
                  id={`${id}-${which}`}
                  className={fields.input}
                  inputMode="decimal"
                  value={field[which] ?? ''}
                  onChange={(event) =>
                    onChange({ ...field, [which]: parseNumber(event.target.value) })
                  }
                />
              </div>
            ))}
            <div className={fields.field}>
              <div className={fields.labelRow}>
                <label htmlFor={`${id}-unit`} className={fields.label}>
                  Unidade
                </label>
                <span className={fields.hint}>opcional</span>
              </div>
              <input
                id={`${id}-unit`}
                className={fields.input}
                value={field.unit ?? ''}
                maxLength={30}
                placeholder="Ex.: metros"
                onChange={(event) =>
                  onChange({
                    ...field,
                    unit: event.target.value.trim() === '' ? undefined : event.target.value,
                  })
                }
              />
            </div>
          </div>
          <label className={styles.check}>
            <input
              type="checkbox"
              checked={field.integer}
              onChange={(event) => onChange({ ...field, integer: event.target.checked })}
            />
            Só números inteiros
          </label>
        </>
      ) : null}

      {field.type === 'select' ? (
        <fieldset className={fields.field} style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className={fields.label}>Opções (escolha única)</legend>
          <ol className={styles.list}>
            {field.options.map((option, optionIndex) => {
              const optionName = option.label.trim() || `Opção ${optionIndex + 1}`;
              const setOption = (patch: Partial<typeof option>) =>
                onChange({
                  ...field,
                  options: field.options.map((item) =>
                    item.id === option.id ? { ...item, ...patch } : item,
                  ),
                });
              return (
                <li key={option.id} className={styles.item}>
                  <span className={styles.itemIndex}>{optionIndex + 1}</span>
                  <input
                    className={fields.input}
                    style={{ flex: 1, minWidth: 0 }}
                    aria-label={`Opção ${optionIndex + 1}`}
                    value={option.label}
                    maxLength={PROBLEM_NAME_MAX}
                    onChange={(event) => setOption({ label: event.target.value })}
                  />
                  <label className={styles.check} style={{ minHeight: 36 }}>
                    <input
                      type="checkbox"
                      checked={option.risk}
                      onChange={(event) => setOption({ risk: event.target.checked })}
                    />
                    Risco
                  </label>
                  <ReorderButtons
                    name={optionName}
                    index={optionIndex}
                    count={field.options.length}
                    onMove={(delta) =>
                      onChange({ ...field, options: moveItem(field.options, optionIndex, delta) })
                    }
                    onRemove={
                      field.options.length > SELECT_OPTIONS_MIN
                        ? () =>
                            onChange({
                              ...field,
                              options: field.options.filter((item) => item.id !== option.id),
                            })
                        : undefined
                    }
                    removeLabel="Remover a opção"
                    disabled={disabled}
                  />
                </li>
              );
            })}
          </ol>
          <div>
            <Button
              variant="secondary"
              size="sm"
              icon={<Plus size={15} aria-hidden="true" />}
              disabled={disabled || field.options.length >= SELECT_OPTIONS_MAX}
              onClick={() => onChange({ ...field, options: [...field.options, newOption()] })}
            >
              Adicionar opção
            </Button>
          </div>
          <p className={fields.help}>
            “Risco” marca a solicitação com o selo de risco quando o cidadão escolhe a opção.
          </p>
        </fieldset>
      ) : null}
    </li>
  );
}
