import type { CategoryOption } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  answersPayload,
  keepAnswers,
  questionsOf,
  unansweredQuestions,
  withQuestions,
} from './questions';

const pista = { id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' };
const sinal = { id: '99999999-9999-4999-8999-999999999999', text: 'Tem sinalização?' };
const buraco: CategoryOption = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  questions: [pista, sinal],
};
const semPerguntas: CategoryOption = {
  ...buraco,
  id: '66666666-6666-4666-8666-666666666666',
  questions: [],
};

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
    expect(keepAnswers({ ...buraco, questions: [sinal] }, answers)).toEqual({ [sinal.id]: false });
    expect(keepAnswers(buraco, answers)).toEqual(answers);
  });

  it('o envio leva as respostas na ordem das perguntas; tipo sem perguntas não leva nada', () => {
    expect(answersPayload(buraco, { [sinal.id]: true, [pista.id]: false })).toEqual([
      { questionId: pista.id, answer: false },
      { questionId: sinal.id, answer: true },
    ]);
    expect(answersPayload(semPerguntas, { [pista.id]: true })).toBeUndefined();
  });

  it('tipos do cache antigo ganham a lista vazia de perguntas', () => {
    const { questions: _q, ...old } = buraco;
    expect(withQuestions([old as CategoryOption, buraco])).toEqual([
      { ...old, questions: [] },
      buraco,
    ]);
  });
});
