import type { ReactNode } from 'react';
import styles from './Badge.module.css';

/**
 * Tons das etiquetas do Pencil:
 * - `muted`: fundo `border`, texto secundário (status + tempo);
 * - `subtle`: fundo `bg` (relatos, raio);
 * - `warning`: `warning-soft` (sugestão, motivo de impedimento);
 * - `success`: `success-soft` ("Ativo");
 * - `danger`: `danger-soft` (prazo vencido);
 * - `primary`: `primary-soft`;
 * - `dark`: `text-primary` com texto branco ("Admin").
 */
export type BadgeTone = 'muted' | 'subtle' | 'warning' | 'success' | 'danger' | 'primary' | 'dark';

export interface BadgeProps {
  tone?: BadgeTone;
  /** Ícone de 14 px à esquerda (lucide-react). */
  icon?: ReactNode;
  /** `sm`: na linha de uma lista densa, ao lado do título, sem esticar a linha (18 de altura). */
  size?: 'md' | 'sm';
  children: ReactNode;
}

export function Badge({ tone = 'muted', icon, size = 'md', children }: BadgeProps) {
  return (
    <span className={`${styles.badge} ${styles[tone]} ${size === 'sm' ? styles.sm : ''}`}>
      {icon}
      {children}
    </span>
  );
}
