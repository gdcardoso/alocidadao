import type { AnswerSnapshot } from '@alocidadao/shared';
import { TriangleAlert } from 'lucide-react';
import styles from './CitizenAnswers.module.css';

export interface CitizenAnswersProps {
  /** As respostas como o cidadão as deu na abertura; null quando o relato veio sem respostas. */
  answers: readonly AnswerSnapshot[] | null;
}

/**
 * Respostas do cidadão às perguntas da abertura (#11), num relato. A resposta que indica risco
 * (Sim numa pergunta de risco) vem destacada com ícone e o texto "indica risco", não só a cor.
 * Sem respostas (app antigo), diz isso: o gestor sabe que não foi um "Não".
 */
export function CitizenAnswers({ answers }: CitizenAnswersProps) {
  if (!answers || answers.length === 0) {
    return <p className={styles.none}>Sem respostas</p>;
  }
  return (
    <dl className={styles.list} aria-label="Respostas do cidadão">
      {answers.map((item) => {
        const risky = item.risk && item.answer;
        return (
          <div
            key={item.questionId}
            className={risky ? `${styles.row} ${styles.risky}` : styles.row}
          >
            <dt className={styles.question}>{item.text}</dt>
            <dd className={styles.answer}>
              {risky ? <TriangleAlert size={14} aria-hidden="true" /> : null}
              {item.answer ? 'Sim' : 'Não'}
              {risky ? <span className={styles.riskNote}> · indica risco</span> : null}
            </dd>
          </div>
        );
      })}
    </dl>
  );
}
