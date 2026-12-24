import type { BuilderTarget, GraphProblem } from '../../workflow/builder/problems';
import { ProblemItems } from './ProblemItems';
import styles from './WorkflowEditorPage.module.css';

/** Resultado do Validar (ou do publicar recusado): pronto para publicar, ou a lista de problemas. */
export function ValidationResult({
  valid,
  problems,
  onOpen,
}: {
  valid: boolean;
  problems: readonly GraphProblem[];
  onOpen: (target: BuilderTarget) => void;
}) {
  return (
    <div
      role={valid ? 'status' : 'alert'}
      className={`${styles.validationBox} ${valid ? styles.validationOk : styles.validationError}`}
    >
      {valid ? (
        <strong>Fluxo validado sem pendências. Pronto para publicar.</strong>
      ) : (
        <>
          <strong>
            Foram encontrados {problems.length} {problems.length === 1 ? 'problema' : 'problemas'}{' '}
            de validação:
          </strong>
          <ul className={styles.issueList}>
            <ProblemItems problems={problems} onOpen={onOpen} />
          </ul>
        </>
      )}
    </div>
  );
}
