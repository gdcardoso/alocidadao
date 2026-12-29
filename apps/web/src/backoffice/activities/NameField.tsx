import { useState } from 'react';
import fields from '../../ui/Field.module.css';
import { MissingNote } from '../../ui/MissingNote';

export const CATALOG_NAME_MIN = 2;

export interface NameFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  maxLength: number;
  placeholder?: string;
  help?: string;
  /** Recusa da API (nome repetido), sob o campo. */
  error: string | null;
  disabled?: boolean;
}

/** O nome dos itens do catálogo: obrigatório, de 2 letras para cima; o aviso só em âmbar depois de sair do campo. */
export function NameField({
  id,
  label,
  value,
  onChange,
  maxLength,
  placeholder,
  help,
  error,
  disabled,
}: NameFieldProps) {
  const [left, setLeft] = useState(false);
  const trimmed = value.trim();
  const tooShort = trimmed.length < CATALOG_NAME_MIN;
  const describedBy = [
    help ? `${id}-help` : null,
    error ? `${id}-error` : null,
    tooShort ? `${id}-missing` : null,
  ]
    .filter(Boolean)
    .join(' ');
  return (
    <div className={fields.field}>
      <div className={fields.labelRow}>
        <label htmlFor={id} className={fields.label}>
          {label}
        </label>
        <span className={fields.hint}>obrigatório</span>
      </div>
      <input
        id={id}
        className={fields.input}
        value={value}
        maxLength={maxLength}
        placeholder={placeholder}
        disabled={disabled}
        aria-invalid={error !== null}
        aria-describedby={describedBy || undefined}
        onChange={(event) => onChange(event.target.value)}
        onBlur={(event) => event.target.value.trim() && setLeft(true)}
      />
      {help ? (
        <p id={`${id}-help`} className={fields.help}>
          {help}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className={fields.error}>
          {error}
        </p>
      ) : null}
      {tooShort && !disabled ? (
        <MissingNote
          id={`${id}-missing`}
          text={
            trimmed === '' ? 'Escreva o nome.' : `Escreva pelo menos ${CATALOG_NAME_MIN} letras.`
          }
          quiet={trimmed === '' || !left}
        />
      ) : null}
    </div>
  );
}
