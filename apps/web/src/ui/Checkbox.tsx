import { Check, Minus } from 'lucide-react';
import { useEffect, useRef } from 'react';
import styles from './Checkbox.module.css';

export interface CheckboxProps {
  checked: boolean;
  /** Parte marcada (cabeçalho de "selecionar todas" com só algumas marcadas). */
  indeterminate?: boolean;
  label: string;
  disabled?: boolean;
  /** Dica ao passar o mouse (ex.: por que está desativada). */
  title?: string;
  onChange: (checked: boolean) => void;
}

/** Caixa de seleção do painel (22 px, área de toque de 44 px), com estado "parcial". */
export function Checkbox({
  checked,
  indeterminate = false,
  label,
  disabled,
  title,
  onChange,
}: CheckboxProps) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    // O clique na área em volta não chega à linha da tabela (que abre a gaveta).
    <label className={styles.hit} title={title} onClick={(event) => event.stopPropagation()}>
      <span className={styles.wrap}>
        <input
          ref={ref}
          type="checkbox"
          className={styles.box}
          aria-label={label}
          checked={checked}
          disabled={disabled}
          onChange={(event) => onChange(event.target.checked)}
        />
        {indeterminate ? (
          <Minus size={14} className={styles.icon} aria-hidden="true" />
        ) : (
          <Check size={14} className={styles.icon} aria-hidden="true" />
        )}
      </span>
    </label>
  );
}
