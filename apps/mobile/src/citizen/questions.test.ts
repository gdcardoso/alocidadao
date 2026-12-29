import type { CategoryOption } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  answersPayload,
  keepAnswers,
  questionsOf,
  unansweredQuestions,
  withForms,
} from './questions';
import { categoryOption, yesNoForm } from './test-category';

const pista = { id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' };
const sinal = { id: '99999999-9999-4999-8999-999999999999', text: 'Tem sinalização?' };
const buraco = categoryOption({ form: yesNoForm([pista, sinal]) });
const semPerguntas = categoryOption({ id: '66666666-6666-4666-8666-666666666666' });

describe('perguntas da abertura', () => {
  it('sem tipo escolhido não há perguntas', () => {
    expect(questionsOf(null)).toEqual([]);
    expect(unansweredQuestions(null, {})).toEqual([]);
    expect(answersPayload(null, {})).toBeUndefined();
  });

  it('lista as perguntas ainda sem resposta (Não também conta como resposta)', () => {
    expect(unansweredQuestions(buraco, {})).toEqual([pista, sinal]);
    expect(unansweredQuestions(buraco, { [pista.id]: false })).toEqual([sinal]);
  });

  it('ao trocar de tipo ou recarregar as perguntas, fica só o que ainda vale', () => {
    const answers = { [pista.id]: true, [sinal.id]: false };
    expect(keepAnswers(semPerguntas, answers)).toEqual({});
    expect(keepAnswers({ ...buraco, form: yesNoForm([sinal]) }, answers)).toEqual({
      [sinal.id]: false,
    });
    expect(keepAnswers(buraco, answers)).toEqual(answers);
  });

  it('o envio leva as respostas pelo id do campo; tipo sem perguntas não leva nada', () => {
    expect(answersPayload(buraco, { [sinal.id]: true, [pista.id]: false })).toEqual({
      [pista.id]: false,
      [sinal.id]: true,
    });
    expect(answersPayload(semPerguntas, { [pista.id]: true })).toBeUndefined();
  });

  it('só os campos Sim/Não do formulário viram perguntas', () => {
    const mixed = categoryOption({
      form: {
        ...yesNoForm([pista]),
        fields: [
          ...yesNoForm([pista]).fields,
          { id: sinal.id, type: 'checkbox', label: 'Confirmo', required: true },
        ],
      },
    });
    expect(questionsOf(mixed)).toEqual([pista]);
  });

  it('tipos do cache antigo, sem formulário, ficam de fora até o próximo locate', () => {
    const { form: _form, ...old } = buraco;
    expect(withForms([old as CategoryOption, buraco])).toEqual([buraco]);
  });
});
