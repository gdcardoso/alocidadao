import {
  PANEL_TRANSITION_KEYS,
  PANEL_TRANSITION_LABELS,
  type PanelTransitionKey,
} from '@alocidadao/shared';
import { panelActionOf, type FormItem } from './editor-form';
import styles from './WorkflowEditorPage.module.css';

const NO_ACTION = '';

interface PanelActionFieldProps {
  id: string;
  item: FormItem<{ key: string; label: string; fromStepKey: string; toStepKey: string }>;
  disabled: boolean;
  onChange: (action: PanelTransitionKey | null) => void;
}

/**
 * Liga a transição a um botão próprio do painel (Atribuir equipe, Recusar…). O painel só move o
 * workflow junto quando acha a chave reservada exata, e a chave agora sai do rótulo: por isso a
 * ligação é escolhida aqui. Na transição salva, a ação vem da chave e não muda mais.
 */
export function PanelActionField({ id, item, disabled, onChange }: PanelActionFieldProps) {
  const action = panelActionOf(item);
  if (item.keyLocked) {
    return (
      <div>
        <span className={styles.fieldLabel}>Ação do painel</span>
        <span className={styles.readonlyValue}>
          {action ? PANEL_TRANSITION_LABELS[action] : 'Nenhuma'}
        </span>
        <span className={styles.keyHint}>Fixa: vem da chave salva.</span>
      </div>
    );
  }
  return (
    <div>
      <label className={styles.fieldLabel} htmlFor={id}>
        Ação do painel
      </label>
      <select
        id={id}
        className={styles.smallSelect}
        value={action ?? NO_ACTION}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
        onChange={(e) =>
          onChange(e.target.value === NO_ACTION ? null : (e.target.value as PanelTransitionKey))
        }
      >
        <option value={NO_ACTION}>Nenhuma (botão do fluxo)</option>
        {PANEL_TRANSITION_KEYS.map((key) => (
          <option key={key} value={key}>
            {PANEL_TRANSITION_LABELS[key]}
          </option>
        ))}
      </select>
      <span id={`${id}-hint`} className={styles.keyHint}>
        Escolha quando esta transição for a do botão próprio do painel.
      </span>
    </div>
  );
}
