import { Plus } from 'lucide-react';
import { useId } from 'react';
import { Button } from '../../ui/Button';
import styles from './FlowBuilder.module.css';
import type { BuilderTarget } from './problems';
import { rowName } from './labels';
import { ProblemSign } from './ProblemSign';

export interface IndexStepRow {
  uid: string;
  name: string;
  meta: string;
  hasProblem: boolean;
}

export interface IndexTransitionRow {
  uid: string;
  label: string;
  fromName: string;
  toName: string;
  hasProblem: boolean;
}

export interface FlowIndexProps {
  steps: readonly IndexStepRow[];
  transitions: readonly IndexTransitionRow[];
  selected: BuilderTarget | null;
  onOpen: (target: BuilderTarget) => void;
  /** "+ Etapa" no índice (só no modo de edição). */
  onAddStep?: () => void;
}

/**
 * Índice compacto abaixo do diagrama: uma linha por etapa e por transição. É a alternativa
 * completa ao desenho para teclado e leitor de tela, e lista também a transição sem seta.
 */
export function FlowIndex({ steps, transitions, selected, onOpen, onAddStep }: FlowIndexProps) {
  const stepsId = useId();
  const transitionsId = useId();
  const isSelected = (kind: BuilderTarget['kind'], uid: string) =>
    selected?.kind === kind && selected.uid === uid;
  const rowClass = (kind: BuilderTarget['kind'], uid: string) =>
    isSelected(kind, uid) ? `${styles.rowButton} ${styles.rowSelected}` : styles.rowButton;

  return (
    <div className={styles.index}>
      <section aria-labelledby={stepsId}>
        <div className={styles.indexHeader}>
          <h3 id={stepsId} className={styles.subsectionTitle}>
            Etapas ({steps.length})
          </h3>
          {onAddStep ? (
            <Button
              variant="secondary"
              size="sm"
              aria-label="Adicionar etapa"
              data-add-step=""
              onClick={onAddStep}
            >
              <Plus size={15} aria-hidden="true" />
              Etapa
            </Button>
          ) : null}
        </div>
        <ul className={styles.linkList}>
          {steps.map((step) => (
            <li key={step.uid}>
              <button
                type="button"
                className={rowClass('step', step.uid)}
                data-index-uid={step.uid}
                aria-label={rowName([step.name, step.meta], step.hasProblem)}
                aria-current={isSelected('step', step.uid) ? 'true' : undefined}
                onClick={() => onOpen({ kind: 'step', uid: step.uid })}
              >
                <span className={styles.rowMain}>{step.name}</span>
                <span className={styles.rowMeta}>{step.meta}</span>
                {step.hasProblem ? <ProblemSign /> : null}
              </button>
            </li>
          ))}
        </ul>
      </section>
      <section aria-labelledby={transitionsId}>
        <div className={styles.indexHeader}>
          <h3 id={transitionsId} className={styles.subsectionTitle}>
            Transições ({transitions.length})
          </h3>
        </div>
        {transitions.length === 0 ? (
          <p className={styles.muted}>Nenhuma transição ainda.</p>
        ) : (
          <ul className={styles.linkList}>
            {transitions.map((t) => (
              <li key={t.uid}>
                <button
                  type="button"
                  className={rowClass('transition', t.uid)}
                  data-index-uid={t.uid}
                  aria-label={rowName([t.label, `de ${t.fromName} para ${t.toName}`], t.hasProblem)}
                  aria-current={isSelected('transition', t.uid) ? 'true' : undefined}
                  onClick={() => onOpen({ kind: 'transition', uid: t.uid })}
                >
                  <span className={styles.rowMain}>{t.label}</span>
                  <span className={styles.rowMeta}>
                    de {t.fromName} para {t.toName}
                  </span>
                  {t.hasProblem ? <ProblemSign /> : null}
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
