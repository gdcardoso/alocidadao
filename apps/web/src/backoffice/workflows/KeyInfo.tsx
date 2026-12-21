import { useId } from 'react';
import type { FormItem } from './editor-form';
import styles from './WorkflowEditorPage.module.css';

/**
 * Chave interna em texto, só para consulta e suporte: o sistema gera pelo nome e ela fica fixa
 * depois de salva, porque o painel e o motor dependem dela.
 */
interface KeyInfoProps {
  label: string;
  item: FormItem<{ key: string }>;
  /** Quando a chave do item novo fica fixa: "ao salvar" (workflow) ou "ao publicar" (template). */
  fixedWhen?: string;
}

export function KeyInfo({ label, item, fixedWhen = 'ao salvar' }: KeyInfoProps) {
  const labelId = useId();
  return (
    <div role="group" aria-labelledby={labelId}>
      <span id={labelId} className={styles.fieldLabel}>
        {label}
      </span>
      <code className={styles.keyValue}>{item.key}</code>
      <span className={styles.keyHint}>
        {item.keyLocked ? 'Fixa: não muda mais.' : `Gerada pelo nome; fica fixa ${fixedWhen}.`}
      </span>
    </div>
  );
}
