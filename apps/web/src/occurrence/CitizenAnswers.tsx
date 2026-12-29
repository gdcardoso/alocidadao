import type { RequestAnswerView, RequestProblemView } from '@alocidadao/shared';
import { TriangleAlert } from 'lucide-react';
import styles from './CitizenAnswers.module.css';

export interface CitizenAnswersProps {
  /** As respostas como o cidadão as deu na abertura (perguntas antigas e formulário). */
  answers: readonly RequestAnswerView[];
  /** O problema escolhido; nulo nas solicitações de antes do catálogo de atividades. */
  problem?: RequestProblemView | null;
}

/**
 * O que o cidadão informou na abertura, num relato: o problema e as respostas do formulário,
 * como eram na época. A resposta que indica risco vem destacada com ícone e o texto "indica
 * risco", não só a cor. Sem nada, diz isso: o gestor sabe que não foi um "Não".
 */
export function CitizenAnswers({ answers, problem = null }: CitizenAnswersProps) {
  if (answers.length === 0 && !problem) {
    return <p className={styles.none}>Sem respostas</p>;
  }
  return (
    <dl className={styles.list} aria-label="Respostas do cidadão">
      {problem ? (
        <div className={styles.row}>
          <dt className={styles.question}>Problema</dt>
          <dd className={styles.answer}>{problem.name}</dd>
        </div>
      ) : null}
      {answers.map((item) => (
        <div key={item.label} className={item.risk ? `${styles.row} ${styles.risky}` : styles.row}>
          <dt className={styles.question}>{item.label}</dt>
          <dd className={styles.answer}>
            {item.risk ? <TriangleAlert size={14} aria-hidden="true" /> : null}
            {item.display}
            {item.risk ? <span className={styles.riskNote}> · indica risco</span> : null}
          </dd>
        </div>
      ))}
    </dl>
  );
}
