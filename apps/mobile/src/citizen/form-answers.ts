import {
  PROBLEM_OTHER,
  validateOpening,
  type CategoryOption,
  type CitizenFormField,
  type FormAnswers,
  type OpeningError,
  type OpeningErrorCode,
} from '@alocidadao/shared';

// Campos do formulário da atividade na abertura, sem nada nativo (testável em Node).

/**
 * Valor do rascunho, pelo id do campo. Número fica como o texto digitado ("2,5") até o envio,
 * para o campo mostrar o que o cidadão escreveu e a validação dizer se não é número.
 */
export type DraftValue = boolean | string;
export type DraftAnswers = Readonly<Record<string, DraftValue>>;

/** Campos que o cidadão preenche (o link é só um botão, sem resposta). */
export type AnswerField = Exclude<CitizenFormField, { type: 'link' }>;
export type LinkField = Extract<CitizenFormField, { type: 'link' }>;

export function answerFields(category: CategoryOption | null): AnswerField[] {
  return (category?.form?.fields ?? []).filter(
    (field): field is AnswerField => field.type !== 'link',
  );
}

export function linkFields(category: CategoryOption | null): LinkField[] {
  return (category?.form?.fields ?? []).filter(
    (field): field is LinkField => field.type === 'link',
  );
}

/** O valor ainda cabe no campo: mesmo tipo e, na lista, opção que ainda existe. */
function fits(field: AnswerField, value: DraftValue): boolean {
  switch (field.type) {
    case 'yes_no':
    case 'checkbox':
      return typeof value === 'boolean';
    case 'text':
    case 'number':
      return typeof value === 'string';
    case 'select':
      return typeof value === 'string' && field.options.some((option) => option.id === value);
  }
}

/**
 * As respostas que continuam valendo para o tipo (o escolhido agora ou o mesmo tipo com o
 * formulário recarregado depois de `form_changed`): só as de campos que ele ainda tem.
 */
export function keepAnswers(category: CategoryOption | null, answers: DraftAnswers): DraftAnswers {
  const kept: Record<string, DraftValue> = {};
  for (const field of answerFields(category)) {
    const value = answers[field.id];
    if (value !== undefined && fits(field, value)) kept[field.id] = value;
  }
  return kept;
}

/** "2,5" ou "2.5" vira 2,5; o que não é número fica como texto (a validação recusa). */
function toNumber(raw: string): number | string {
  const text = raw.trim().replace(',', '.');
  const parsed = Number(text);
  return text !== '' && Number.isFinite(parsed) ? parsed : raw;
}

/**
 * As respostas no formato do envio. Fica de fora o que está em branco e a confirmação
 * desmarcada (para a API são o mesmo que não responder). Sem nada, não vai nada.
 */
export function answersPayload(
  category: CategoryOption | null,
  answers: DraftAnswers,
): FormAnswers | undefined {
  const payload: Record<string, boolean | number | string> = {};
  for (const field of answerFields(category)) {
    const value = answers[field.id];
    if (value === undefined) continue;
    if (typeof value === 'string') {
      if (value.trim() === '') continue;
      payload[field.id] = field.type === 'number' ? toNumber(value) : value;
    } else if (field.type === 'checkbox' && value === false) {
      continue;
    } else {
      payload[field.id] = value;
    }
  }
  return Object.keys(payload).length === 0 ? undefined : payload;
}

/** O que a abertura precisa para ser conferida, como na API. */
export interface OpeningDraft {
  category: CategoryOption | null;
  problemId: string | undefined;
  description: string;
  photoCount: number;
  answers: DraftAnswers;
  anonymous: boolean;
}

/** Os erros da abertura pela mesma regra da API (`validateOpening`); sem tipo, nenhum. */
export function openingErrors(draft: OpeningDraft): OpeningError[] {
  const { category } = draft;
  if (!category?.form) return [];
  const result = validateOpening({
    form: category.form,
    problems: category.problems,
    allowOther: category.allowOther,
    problemId: draft.problemId,
    description: draft.description,
    photoCount: draft.photoCount,
    answers: answersPayload(category, draft.answers),
    anonymous: draft.anonymous,
  });
  return result.ok ? [] : result.errors;
}

/** Erro do campo para mostrar já, enquanto o cidadão preenche: o "falta preencher" não entra. */
export function liveError(errors: readonly OpeningError[], field: string): OpeningErrorCode | null {
  const found = errors.find((error) => error.field === field && error.code !== 'required');
  return found?.code ?? null;
}

/** Texto do erro de um campo extra. */
export function fieldErrorText(field: AnswerField, code: OpeningErrorCode): string {
  if (code === 'required') {
    return field.type === 'checkbox' ? 'Marque para enviar.' : 'Preencha para enviar.';
  }
  if (code === 'too_long' && field.type === 'text') {
    return `Use até ${field.maxLength} caracteres.`;
  }
  if (field.type === 'number') {
    if (code === 'out_of_range') {
      const unit = field.unit ? ` ${field.unit}` : '';
      if (field.min !== undefined && field.max !== undefined) {
        return `Informe um número de ${field.min} a ${field.max}${unit}.`;
      }
      if (field.min !== undefined) return `Informe pelo menos ${field.min}${unit}.`;
      if (field.max !== undefined) return `Informe até ${field.max}${unit}.`;
    }
    return field.integer ? 'Informe um número inteiro.' : 'Informe um número.';
  }
  return 'Confira este campo.';
}

/** O "Outro" no select, quando a atividade permite. */
export const OTHER_PROBLEM = { id: PROBLEM_OTHER, name: 'Outro' } as const;

/** As opções do select do problema: na ordem cadastrada, com "Outro" por último (RF-30). */
export function problemOptions(category: CategoryOption | null): { id: string; name: string }[] {
  if (!category) return [];
  return category.allowOther ? [...category.problems, OTHER_PROBLEM] : [...category.problems];
}

/** Tipos guardados por um app antigo vêm sem formulário: ficam de fora até o próximo locate. */
export function withForms(categories: readonly CategoryOption[]): CategoryOption[] {
  return categories.filter(
    (category) => Array.isArray(category.form?.fields) && Array.isArray(category.problems),
  );
}

/** Aviso da tela quando a API diz que o formulário mudou desde que a tela abriu. */
export const FORM_CHANGED = 'O formulário deste tipo mudou. Confira os campos e envie de novo.';

/** Aviso quando a API exige o que esta versão do app não manda. */
export const APP_OUTDATED = 'Atualize o app para enviar esta solicitação.';
