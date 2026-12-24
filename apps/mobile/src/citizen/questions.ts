import type { CategoryOption, CitizenCategoryQuestion, RequestAnswer } from '@alocidadao/shared';

// Perguntas de sim/não da abertura (#11), sem nada nativo (testável em Node).

/** Respostas do rascunho, pelo id da pergunta. */
export type DraftAnswers = Readonly<Record<string, boolean>>;

/** As perguntas do tipo; o tipo guardado por um app antigo não as tem. */
export function questionsOf(category: CategoryOption | null): readonly CitizenCategoryQuestion[] {
  return category?.questions ?? [];
}

/** Perguntas do tipo ainda sem Sim ou Não. */
export function unansweredQuestions(
  category: CategoryOption | null,
  answers: DraftAnswers,
): CitizenCategoryQuestion[] {
  return questionsOf(category).filter((question) => !(question.id in answers));
}

/**
 * As respostas que continuam valendo para o tipo (o escolhido agora ou o mesmo tipo com as
 * perguntas recarregadas): só as de perguntas que ele ainda tem.
 */
export function keepAnswers(category: CategoryOption | null, answers: DraftAnswers): DraftAnswers {
  const kept: Record<string, boolean> = {};
  for (const question of questionsOf(category)) {
    const answer = answers[question.id];
    if (answer !== undefined) kept[question.id] = answer;
  }
  return kept;
}

/**
 * As respostas do envio, na ordem das perguntas. Sem perguntas no tipo, não vai nada (a API
 * aceita a solicitação sem respostas).
 */
export function answersPayload(
  category: CategoryOption | null,
  answers: DraftAnswers,
): RequestAnswer[] | undefined {
  const questions = questionsOf(category);
  if (questions.length === 0) return undefined;
  return questions.flatMap((question) => {
    const answer = answers[question.id];
    return answer === undefined ? [] : [{ questionId: question.id, answer }];
  });
}

/** Tipos guardados por um app antigo vêm sem `questions`: passam a ter a lista vazia. */
export function withQuestions(categories: readonly CategoryOption[]): CategoryOption[] {
  return categories.map((category) => ({ ...category, questions: category.questions ?? [] }));
}

/** Aviso da tela quando a API recusa as respostas (as perguntas mudaram desde que a tela abriu). */
export const QUESTIONS_CHANGED =
  'As perguntas deste tipo mudaram. Confira as respostas e envie de novo.';
