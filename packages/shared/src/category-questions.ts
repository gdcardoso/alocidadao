import { z } from 'zod';

/**
 * Perguntas de sim/não que a categoria faz ao cidadão na abertura (#11). Ficam em
 * `categories.extra_fields`; só a equipe Alô Cidadão as edita (backoffice).
 */
export const CATEGORY_QUESTIONS_MAX = 5;
export const CATEGORY_QUESTION_TEXT_MAX = 120;

/** Chave de comparação do texto: sem diferenciar maiúsculas, acentos e espaços repetidos. */
function questionTextKey(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export const categoryQuestionSchema = z.object({
  /** Estável entre edições: a resposta aponta para ele. */
  id: z.string().uuid(),
  text: z.string().trim().min(1).max(CATEGORY_QUESTION_TEXT_MAX),
  /** Um "Sim" nesta pergunta indica risco (selo "Risco" no painel). */
  risk: z.boolean(),
});
export type CategoryQuestion = z.infer<typeof categoryQuestionSchema>;

export const categoryQuestionsSchema = z
  .array(categoryQuestionSchema)
  .max(CATEGORY_QUESTIONS_MAX)
  .superRefine((questions, ctx) => {
    const ids = new Set<string>();
    const texts = new Set<string>();
    questions.forEach((question, index) => {
      if (ids.has(question.id)) {
        ctx.addIssue({ code: 'custom', message: 'duplicate_question_id', path: [index, 'id'] });
      }
      ids.add(question.id);
      const key = questionTextKey(question.text);
      if (texts.has(key)) {
        ctx.addIssue({ code: 'custom', message: 'duplicate_question_text', path: [index, 'text'] });
      }
      texts.add(key);
    });
  });

/** Corpo da rota do backoffice que substitui as perguntas da categoria. */
export const categoryQuestionsBodySchema = z.object({ questions: categoryQuestionsSchema });
export type CategoryQuestionsBody = z.infer<typeof categoryQuestionsBodySchema>;

/** A pergunta como o app do cidadão a recebe: sem a marca de risco. */
export const citizenCategoryQuestionSchema = categoryQuestionSchema.pick({ id: true, text: true });
export type CitizenCategoryQuestion = z.infer<typeof citizenCategoryQuestionSchema>;

/** Resposta enviada pelo app na abertura. */
export const requestAnswerSchema = z.object({
  questionId: z.string().uuid(),
  answer: z.boolean(),
});
export type RequestAnswer = z.infer<typeof requestAnswerSchema>;

export const requestAnswersSchema = z.array(requestAnswerSchema).max(CATEGORY_QUESTIONS_MAX);

/**
 * Pergunta e resposta como eram no momento da abertura, gravadas em `requests.extra.answers`:
 * editar a pergunta depois não muda a solicitação antiga.
 */
export const answerSnapshotSchema = z.object({
  questionId: z.string().uuid(),
  text: z.string(),
  risk: z.boolean(),
  answer: z.boolean(),
});
export type AnswerSnapshot = z.infer<typeof answerSnapshotSchema>;

export type AnswersValidation =
  | { ok: true; snapshot: AnswerSnapshot[] | null }
  | { ok: false; error: 'unknown_question' | 'missing_answer' | 'duplicate_answer' };

/**
 * Confere as respostas contra as perguntas atuais da categoria. Sem `answers` (app antigo), a
 * solicitação é aceita sem respostas (`snapshot: null`); com `answers`, toda pergunta precisa de
 * exatamente uma resposta. O snapshot segue a ordem das perguntas.
 */
export function validateAnswers(
  questions: readonly CategoryQuestion[],
  answers: readonly RequestAnswer[] | undefined,
): AnswersValidation {
  if (answers === undefined) return { ok: true, snapshot: null };
  const byQuestion = new Map<string, boolean>();
  const known = new Set(questions.map((question) => question.id));
  for (const { questionId, answer } of answers) {
    if (!known.has(questionId)) return { ok: false, error: 'unknown_question' };
    if (byQuestion.has(questionId)) return { ok: false, error: 'duplicate_answer' };
    byQuestion.set(questionId, answer);
  }
  const snapshot: AnswerSnapshot[] = [];
  for (const question of questions) {
    const answer = byQuestion.get(question.id);
    if (answer === undefined) return { ok: false, error: 'missing_answer' };
    snapshot.push({ questionId: question.id, text: question.text, risk: question.risk, answer });
  }
  return { ok: true, snapshot };
}

/** A solicitação indica risco: um "Sim" em pergunta marcada como de risco. */
export function hasRisk(snapshot: readonly AnswerSnapshot[] | null | undefined): boolean {
  return snapshot?.some((item) => item.risk && item.answer) ?? false;
}

/** Perguntas que a categoria "Buraco na via" recebe nas prefeituras novas (ids gerados na hora). */
export const BURACO_SUGGESTED_QUESTIONS: readonly Omit<CategoryQuestion, 'id'>[] = [
  { text: 'O buraco está no meio da pista?', risk: true },
  { text: 'O buraco já causou algum acidente?', risk: true },
];
