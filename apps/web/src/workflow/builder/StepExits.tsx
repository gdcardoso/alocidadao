import { ArrowRight, Plus } from 'lucide-react';
import { useId, useRef, useState, type KeyboardEvent } from 'react';
import { flushSync } from 'react-dom';
import { Button } from '../../ui/Button';
import styles from './FlowBuilder.module.css';
import { rowName } from './labels';
import { ProblemSign } from './ProblemSign';

export interface ExitRow {
  uid: string;
  label: string;
  /** Nome da etapa de destino ("etapa removida" quando ela não existe mais). */
  toName: string;
  hasProblem: boolean;
}

export interface StepExitsProps {
  exits: readonly ExitRow[];
  /** Etapas que podem ser destino de uma saída nova (`uid` e nome). */
  targets: readonly { uid: string; name: string }[];
  editable: boolean;
  onOpenTransition: (uid: string) => void;
  onCreateExit: (toUid: string) => void;
}

/** Saídas da etapa aberta: as transições que partem dela e "+ Saída para…". */
export function StepExits({
  exits,
  targets,
  editable,
  onOpenTransition,
  onCreateExit,
}: StepExitsProps) {
  const titleId = useId();
  const selectId = useId();
  const toggleRef = useRef<HTMLButtonElement>(null);
  const [creating, setCreating] = useState(false);
  const [toUid, setToUid] = useState('');
  const chosen = targets.some((t) => t.uid === toUid) ? toUid : (targets[0]?.uid ?? '');

  // O formulário some e o foco volta ao botão que o abriu (senão cairia no `body`).
  const cancel = () => {
    flushSync(() => setCreating(false));
    toggleRef.current?.focus();
  };

  // Esc fecha só o formulário; `preventDefault` avisa o painel para não fechar também.
  const onFormKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    cancel();
  };

  return (
    <div className={styles.subsection} role="group" aria-labelledby={titleId}>
      <h4 id={titleId} className={styles.subsectionTitle}>
        Saídas
      </h4>
      {exits.length === 0 ? (
        <p className={styles.muted}>Nenhuma saída: a etapa ainda não leva a outra.</p>
      ) : (
        <ul className={styles.linkList}>
          {exits.map((exit) => (
            <li key={exit.uid}>
              <button
                type="button"
                className={styles.rowButton}
                data-exit-uid={exit.uid}
                aria-label={rowName([exit.label, `para ${exit.toName}`], exit.hasProblem)}
                onClick={() => onOpenTransition(exit.uid)}
              >
                <span className={styles.rowMain}>{exit.label}</span>
                <ArrowRight size={14} aria-hidden="true" />
                <span className={styles.rowMeta}>{exit.toName}</span>
                {exit.hasProblem ? <ProblemSign /> : null}
              </button>
            </li>
          ))}
        </ul>
      )}
      {editable && targets.length > 0 ? (
        creating ? (
          <div className={styles.exitForm} onKeyDown={onFormKeyDown}>
            <label className={styles.exitField} htmlFor={selectId}>
              Saída para
              <select
                id={selectId}
                className={styles.select}
                value={chosen}
                autoFocus
                onChange={(event) => setToUid(event.target.value)}
              >
                {targets.map((target) => (
                  <option key={target.uid} value={target.uid}>
                    {target.name}
                  </option>
                ))}
              </select>
            </label>
            <Button
              variant="primary"
              size="sm"
              onClick={() => {
                setCreating(false);
                onCreateExit(chosen);
              }}
            >
              Criar saída
            </Button>
            <Button variant="secondary" size="sm" onClick={cancel}>
              Cancelar
            </Button>
          </div>
        ) : (
          <div>
            <Button ref={toggleRef} variant="secondary" size="sm" onClick={() => setCreating(true)}>
              <Plus size={15} aria-hidden="true" />
              Saída para…
            </Button>
          </div>
        )
      ) : null}
    </div>
  );
}
