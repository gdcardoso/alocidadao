import fields from '../ui/Field.module.css';
import type { AvailableWorkflowTransition } from '@alocidadao/shared';
import {
  transitionTextSpecs,
  type TransitionTextKey,
  type TransitionTexts,
} from './transition-text';
import { MissingNote } from '../ui/MissingNote';

/** Os campos de texto da transição, com o que falta sob o campo que resolve. */
export function TransitionTextFields({
  transition,
  idPrefix,
  texts,
  onChange,
  missing,
}: {
  transition: AvailableWorkflowTransition;
  idPrefix: string;
  texts: TransitionTexts;
  onChange: (texts: TransitionTexts) => void;
  /** O que falta e o campo que resolve (`key`); o id liga o aviso ao campo e ao botão. */
  missing: { id: string; key: TransitionTextKey | null; text: string | null };
}) {
  return (
    <>
      {transitionTextSpecs(transition).map((spec) => (
        <TextField
          key={spec.key}
          id={`${idPrefix}-${spec.key}`}
          label={spec.label}
          hint={spec.hint}
          help={spec.help}
          rows={3}
          max={spec.max}
          value={texts[spec.key]}
          onChange={(value) => onChange({ ...texts, [spec.key]: value })}
          missing={{ id: missing.id, text: missing.key === spec.key ? missing.text : null }}
        />
      ))}
    </>
  );
}

/** Texto livre com rótulo, marca (obrigatório/opcional) e ajuda visível abaixo. */
export function TextField({
  id,
  label,
  hint,
  help,
  rows,
  max,
  value,
  onChange,
  missing,
}: {
  id: string;
  label: string;
  hint: string;
  help: string;
  rows: number;
  max: number;
  value: string;
  onChange: (value: string) => void;
  /** O que falta neste campo (lido também nele); só aparece no campo que resolve. */
  missing?: { id: string; text: string | null };
}) {
  return (
    <div className={fields.field}>
      <div className={fields.labelRow}>
        <label htmlFor={id} className={fields.label}>
          {label}
        </label>
        <span className={fields.hint}>{hint}</span>
      </div>
      <textarea
        id={id}
        className={fields.textarea}
        rows={rows}
        maxLength={max}
        value={value}
        aria-describedby={missing?.text ? `${id}-help ${missing.id}` : `${id}-help`}
        onChange={(e) => onChange(e.target.value)}
      />
      <p id={`${id}-help`} className={fields.hint}>
        {help}
      </p>
      {missing?.text ? (
        // Só vazio: o próximo passo, em cinza; o âmbar fica para o texto curto demais.
        <MissingNote id={missing.id} text={missing.text} quiet={value.trim() === ''} />
      ) : null}
    </div>
  );
}
