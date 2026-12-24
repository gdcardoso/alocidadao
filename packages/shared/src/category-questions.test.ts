import { describe, expect, it } from 'vitest';
import {
  BURACO_SUGGESTED_QUESTIONS,
  CATEGORY_QUESTION_TEXT_MAX,
  categoryQuestionsSchema,
  hasRisk,
  validateAnswers,
  type CategoryQuestion,
} from './category-questions.js';
import {
  BURACO_TEMPLATE_DEFINITION,
  templateStationRoles,
  validateWorkflowTemplateDefinition,
  workflowTemplateDefinitionSchema,
} from './workflow.js';

const pista: CategoryQuestion = {
  id: '11111111-1111-4111-8111-111111111111',
  text: 'Está no meio da pista?',
  risk: true,
};
const acidente: CategoryQuestion = {
  id: '22222222-2222-4222-8222-222222222222',
  text: 'Já causou acidente?',
  risk: true,
};
const sinal: CategoryQuestion = {
  id: '33333333-3333-4333-8333-333333333333',
  text: 'Tem sinalização no local?',
  risk: false,
};

describe('categoryQuestionsSchema', () => {
  it('aceita até 5 perguntas', () => {
    const five = Array.from({ length: 5 }, (_, i) => ({
      ...pista,
      id: `0000000${i}-0000-4000-8000-000000000000`,
      text: `Pergunta ${i}?`,
    }));
    expect(categoryQuestionsSchema.safeParse(five).success).toBe(true);
    const six = [...five, { ...sinal, id: '00000009-0000-4000-8000-000000000000' }];
    expect(categoryQuestionsSchema.safeParse(six).success).toBe(false);
  });

  it('recusa texto vazio, longo demais ou repetido (sem diferenciar acento e caixa)', () => {
    expect(categoryQuestionsSchema.safeParse([{ ...pista, text: '   ' }]).success).toBe(false);
    expect(
      categoryQuestionsSchema.safeParse([
        { ...pista, text: 'a'.repeat(CATEGORY_QUESTION_TEXT_MAX + 1) },
      ]).success,
    ).toBe(false);
    const repeated = categoryQuestionsSchema.safeParse([
      pista,
      { ...sinal, text: '  esta no MEIO da pista? ' },
    ]);
    expect(repeated.success).toBe(false);
    expect(repeated.error?.issues[0]?.message).toBe('duplicate_question_text');
  });

  it('recusa id repetido', () => {
    const result = categoryQuestionsSchema.safeParse([pista, { ...sinal, id: pista.id }]);
    expect(result.error?.issues[0]?.message).toBe('duplicate_question_id');
  });
});

describe('validateAnswers', () => {
  const questions = [pista, acidente, sinal];

  it('sem respostas (app antigo) aceita sem snapshot', () => {
    expect(validateAnswers(questions, undefined)).toEqual({ ok: true, snapshot: null });
  });

  it('monta o snapshot na ordem das perguntas, com texto e marca de risco', () => {
    const result = validateAnswers(questions, [
      { questionId: sinal.id, answer: true },
      { questionId: pista.id, answer: false },
      { questionId: acidente.id, answer: true },
    ]);
    expect(result).toEqual({
      ok: true,
      snapshot: [
        { questionId: pista.id, text: pista.text, risk: true, answer: false },
        { questionId: acidente.id, text: acidente.text, risk: true, answer: true },
        { questionId: sinal.id, text: sinal.text, risk: false, answer: true },
      ],
    });
  });

  it('categoria sem perguntas aceita lista vazia', () => {
    expect(validateAnswers([], [])).toEqual({ ok: true, snapshot: [] });
  });

  it('recusa resposta faltando, pergunta desconhecida e resposta repetida', () => {
    expect(validateAnswers(questions, [{ questionId: pista.id, answer: true }])).toEqual({
      ok: false,
      error: 'missing_answer',
    });
    expect(
      validateAnswers(questions, [
        { questionId: '99999999-9999-4999-8999-999999999999', answer: true },
      ]),
    ).toEqual({ ok: false, error: 'unknown_question' });
    expect(
      validateAnswers(questions, [
        { questionId: pista.id, answer: true },
        { questionId: pista.id, answer: false },
      ]),
    ).toEqual({ ok: false, error: 'duplicate_answer' });
  });
});

describe('hasRisk', () => {
  it('só um "Sim" em pergunta de risco indica risco', () => {
    const base = { questionId: pista.id, text: 'x' };
    expect(hasRisk(null)).toBe(false);
    expect(hasRisk(undefined)).toBe(false);
    expect(hasRisk([])).toBe(false);
    expect(hasRisk([{ ...base, risk: true, answer: false }])).toBe(false);
    expect(hasRisk([{ ...base, risk: false, answer: true }])).toBe(false);
    expect(hasRisk([{ ...base, risk: true, answer: true }])).toBe(true);
  });
});

describe('BURACO_SUGGESTED_QUESTIONS', () => {
  it('são válidas como perguntas de categoria e marcadas como de risco', () => {
    const withIds = BURACO_SUGGESTED_QUESTIONS.map((q, i) => ({
      ...q,
      id: `0000000${i}-0000-4000-8000-000000000000`,
    }));
    expect(categoryQuestionsSchema.safeParse(withIds).success).toBe(true);
    expect(BURACO_SUGGESTED_QUESTIONS.every((q) => q.risk)).toBe(true);
  });
});

describe('BURACO_TEMPLATE_DEFINITION', () => {
  it('é um modelo válido, com Central e Obras e foto exigida na conclusão em campo', () => {
    const definition = workflowTemplateDefinitionSchema.parse(BURACO_TEMPLATE_DEFINITION);
    expect(validateWorkflowTemplateDefinition(definition).valid).toBe(true);
    expect(templateStationRoles(definition)).toEqual(['Central', 'Obras']);
    const photoRequired = definition.transitions.filter((t) => t.requirements.photo);
    expect(photoRequired.map((t) => [t.key, t.trigger])).toEqual([['concluir', 'field_complete']]);
  });
});
