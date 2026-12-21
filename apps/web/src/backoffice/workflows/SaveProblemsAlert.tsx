import { useEffect, useRef } from 'react';
import styles from './WorkflowEditorPage.module.css';

interface SaveProblemsAlertProps {
  problems: readonly string[] | null;
  title?: string;
}

/**
 * Quadro com o que impediu salvar. A região de alerta fica sempre montada e só o conteúdo muda:
 * leitores de tela nem sempre anunciam um `role="alert"` que aparece junto com o texto (ARIA19).
 * A cada nova lista, o quadro rola para a tela e recebe o foco: quem salvou editando um cartão do
 * fim da página veria só o aviso rápido, com a lista lá no topo.
 */
export function SaveProblemsAlert({
  problems,
  title = 'O rascunho não foi salvo. Corrija:',
}: SaveProblemsAlertProps) {
  // A API pode repetir a mesma frase; repetida, ela também quebraria a `key` da lista.
  const unique = [...new Set(problems ?? [])];
  const hasProblems = unique.length > 0;
  const boxRef = useRef<HTMLDivElement>(null);

  // Depende da referência da lista: cada tentativa de salvar cria uma lista nova, então o quadro
  // volta para a tela mesmo quando os problemas são os mesmos da tentativa anterior.
  useEffect(() => {
    const box = boxRef.current;
    if (!box || !problems || problems.length === 0) return;
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    box.scrollIntoView?.({ block: 'start', behavior: reduce ? 'auto' : 'smooth' });
    box.focus({ preventScroll: true });
  }, [problems]);

  return (
    <div
      ref={boxRef}
      tabIndex={hasProblems ? -1 : undefined}
      role="alert"
      className={
        hasProblems ? `${styles.validationBox} ${styles.validationError}` : styles.alertIdle
      }
    >
      {hasProblems ? (
        <>
          <strong>{title}</strong>
          <ul className={styles.issueList}>
            {unique.map((problem) => (
              <li key={problem}>{problem}</li>
            ))}
          </ul>
        </>
      ) : null}
    </div>
  );
}
