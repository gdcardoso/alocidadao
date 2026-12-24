import {
  CATEGORY_QUESTION_TEXT_MAX,
  categoryQuestionsSchema,
  type CategoryQuestion,
} from '@alocidadao/shared';

/**
 * Erro de cada pergunta (pelo id), com as mesmas regras do servidor: texto obrigatório, até 120
 * caracteres e sem repetir na categoria (sem diferenciar acento, caixa e espaços).
 */
export function questionErrors(questions: readonly CategoryQuestion[]): Map<string, string> {
  const errors = new Map<string, string>();
  const result = categoryQuestionsSchema.safeParse(questions);
  if (result.success) return errors;
  for (const issue of result.error.issues) {
    const [index, field] = issue.path;
    if (typeof index !== 'number' || field !== 'text') continue;
    const question = questions[index];
    if (!question || errors.has(question.id)) continue;
    errors.set(
      question.id,
      issue.message === 'duplicate_question_text'
        ? 'Esta pergunta já está na lista.'
        : question.text.trim() === ''
          ? 'Escreva a pergunta.'
          : `Use no máximo ${CATEGORY_QUESTION_TEXT_MAX} caracteres.`,
    );
  }
  return errors;
}
