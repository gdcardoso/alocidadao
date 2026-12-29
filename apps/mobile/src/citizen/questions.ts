import type { CategoryOption, FormAnswers } from '@alocidadao/shared';

// Perguntas de sim/não da abertura, sem nada nativo (testável em Node). São os campos "Sim/Não"
// do formulário da atividade; os outros tipos de campo e o problema chegam com o fluxo novo.

/** Pergunta de sim/não, como a tela a mostra. */
export interface YesNoQuestion {
  id: string;
  text: string;
}

/** Respostas do rascunho, pelo id do campo. */
export type DraftAnswers = Readonly<Record<string, boolean>>;

/** Os campos "Sim/Não" do formulário do tipo; o tipo guardado por um app antigo não os tem. */
export function questionsOf(category: CategoryOption | null): readonly YesNoQuestion[] {
  return (category?.form?.fields ?? []).flatMap((field) =>
    field.type === 'yes_no' ? [{ id: field.id, text: field.label }] : [],
  );
}

/** Perguntas do tipo ainda sem Sim ou Não. */
export function unansweredQuestions(
  category: CategoryOption | null,
  answers: DraftAnswers,
): YesNoQuestion[] {
  return questionsOf(category).filter((question) => !(question.id in answers));
}

/**
 * As respostas que continuam valendo para o tipo (o escolhido agora ou o mesmo tipo com o
 * formulário recarregado): só as de perguntas que ele ainda tem.
 */
export function keepAnswers(category: CategoryOption | null, answers: DraftAnswers): DraftAnswers {
  const kept: Record<string, boolean> = {};
  for (const question of questionsOf(category)) {
    const answer = answers[question.id];
    if (answer !== undefined) kept[question.id] = answer;
  }
  return kept;
}

/** As respostas do envio, pelo id do campo. Sem perguntas no tipo, não vai nada. */
export function answersPayload(
  category: CategoryOption | null,
  answers: DraftAnswers,
): FormAnswers | undefined {
  const kept = keepAnswers(category, answers);
  return Object.keys(kept).length === 0 ? undefined : { ...kept };
}

/** Tipos guardados por um app antigo vêm sem formulário: ficam de fora até o próximo locate. */
export function withForms(categories: readonly CategoryOption[]): CategoryOption[] {
  return categories.filter((category) => Array.isArray(category.form?.fields));
}

/** Aviso da tela quando a API recusa as respostas (o formulário mudou desde que a tela abriu). */
export const QUESTIONS_CHANGED =
  'As perguntas deste tipo mudaram. Confira as respostas e envie de novo.';
