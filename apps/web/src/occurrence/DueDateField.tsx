import { Calendar } from 'lucide-react';
import { useId } from 'react';
import { dueDateHint, todayInSaoPaulo } from '../format/due-date';
import { useNow } from '../format/use-now';
import styles from './DueDateField.module.css';
import { MissingNote } from '../ui/MissingNote';

export interface DueDateFieldProps {
  /** Data `YYYY-MM-DD`; vazio enquanto o padrão não chegou. */
  value: string;
  onChange: (value: string) => void;
  label: string;
  /** Texto à direita do rótulo (13 `text-secondary`). */
  hint?: string;
  /** Ajuda abaixo do campo. */
  help?: string;
  /** O que falta neste campo para confirmar (lido também no campo). */
  missing?: { id: string; text: string | null };
}

/** Campo de data da W2 e da W4: mínimo hoje (Brasília) e a dica `(N dias)` ao lado. */
export function DueDateField({ value, onChange, label, hint, help, missing }: DueDateFieldProps) {
  const now = useNow();
  const today = todayInSaoPaulo(now);
  const id = useId();
  const helpId = useId();
  return (
    <div className={styles.field}>
      <div className={styles.labelRow}>
        <label htmlFor={id} className={styles.label}>
          {label}
        </label>
        {hint ? <span className={styles.hint}>{hint}</span> : null}
      </div>
      <div className={styles.dateRow}>
        <span className={styles.dateBox}>
          <Calendar size={16} aria-hidden="true" />
          <input
            id={id}
            type="date"
            className={styles.dateInput}
            min={today}
            value={value}
            aria-describedby={
              [help ? helpId : null, missing?.text ? missing.id : null].filter(Boolean).join(' ') ||
              undefined
            }
            onChange={(event) => onChange(event.target.value)}
          />
        </span>
        {value && dueDateHint(value, today) ? (
          <span className={styles.dateHint}>{dueDateHint(value, today)}</span>
        ) : null}
      </div>
      {help ? (
        <p id={helpId} className={styles.hint}>
          {help}
        </p>
      ) : null}
      {/* Sem data, é o próximo passo (cinza); data passada ou repetida, âmbar. */}
      {missing?.text ? (
        <MissingNote id={missing.id} text={missing.text} quiet={value === ''} />
      ) : null}
    </div>
  );
}
