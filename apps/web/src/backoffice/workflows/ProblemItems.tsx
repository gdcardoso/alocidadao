import type { BuilderTarget, GraphProblem } from '../../workflow/builder/problems';
import styles from './WorkflowEditorPage.module.css';

/**
 * Itens da lista de problemas. O que tem alvo vira botão que abre o item no painel; o que é do
 * formulário todo fica em texto.
 */
export function ProblemItems({
  problems,
  onOpen,
}: {
  problems: readonly GraphProblem[];
  onOpen?: (target: BuilderTarget) => void;
}) {
  return problems.map((problem, index) => {
    const target = problem.target;
    return (
      // A frase pode se repetir no Validar (dois itens com o mesmo problema): a posição desempata.
      <li key={`${index}-${problem.message}`}>
        {target && onOpen ? (
          <button type="button" className={styles.problemLink} onClick={() => onOpen(target)}>
            {problem.message}
          </button>
        ) : (
          problem.message
        )}
      </li>
    );
  });
}
