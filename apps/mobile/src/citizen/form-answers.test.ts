import type { CategoryOption, CitizenForm } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  answerFields,
  answersPayload,
  fieldErrorText,
  keepAnswers,
  linkFields,
  liveError,
  openingErrors,
  problemOptions,
  withForms,
} from './form-answers';
import { POTHOLE_PROBLEM, categoryOption, yesNoForm } from './test-category';

const ids = {
  purpose: 'a188a369-70ba-4a3a-a5e5-a3a472134f62',
  nivel: 'c0000000-0000-4000-8000-000000000001',
  quintal: 'c0000000-0000-4000-8000-000000000002',
  amount: '7563800d-cb5e-4c85-a29e-80c82d539197',
  accept: '57dcd23b-1120-4ca4-bb48-9da55b76b590',
  note: 'd0000000-0000-4000-8000-000000000001',
  link: 'e0000000-0000-4000-8000-000000000001',
};

/** O formulário Cascalho / Terra, como o locate entrega, com um texto e um link a mais. */
const gravelForm: CitizenForm = {
  ...yesNoForm([]),
  fields: [
    {
      id: ids.purpose,
      type: 'select',
      label: 'Finalidade',
      required: true,
      options: [
        { id: ids.nivel, label: 'Nivelamento de lote' },
        { id: ids.quintal, label: 'Quintal alagadiço' },
      ],
    },
    {
      id: ids.amount,
      type: 'number',
      label: 'Quantidade estimada',
      required: true,
      min: 1,
      max: 10,
      unit: 'caminhões',
      integer: true,
    },
    { id: ids.accept, type: 'checkbox', label: 'Estou ciente da vistoria', required: true },
    { id: ids.note, type: 'text', label: 'Ponto de referência', required: false, maxLength: 5 },
    { id: ids.link, type: 'link', label: 'Ver o cronograma', url: 'https://example.org/c' },
  ],
};
const gravel: CategoryOption = categoryOption({ form: gravelForm, allowOther: false });

const opening = (answers: Record<string, boolean | string>) => ({
  category: gravel,
  problemId: POTHOLE_PROBLEM.id,
  description: '',
  photoCount: 1,
  answers,
  anonymous: false,
});

describe('campos do formulário na abertura', () => {
  it('separa os campos de resposta dos links', () => {
    expect(answerFields(gravel).map((f) => f.id)).toEqual([
      ids.purpose,
      ids.amount,
      ids.accept,
      ids.note,
    ]);
    expect(linkFields(gravel).map((f) => f.id)).toEqual([ids.link]);
  });

  it('o envio converte o número, tira o vazio e a confirmação desmarcada', () => {
    expect(
      answersPayload(gravel, {
        [ids.purpose]: ids.nivel,
        [ids.amount]: ' 2 ',
        [ids.accept]: false,
        [ids.note]: '  ',
      }),
    ).toEqual({ [ids.purpose]: ids.nivel, [ids.amount]: 2 });
    // Vírgula decimal e texto que não é número (a validação recusa).
    const decimal = categoryOption({
      form: { ...gravelForm, fields: [{ ...gravelForm.fields[1]!, integer: false } as never] },
    });
    expect(answersPayload(decimal, { [ids.amount]: '2,5' })).toEqual({ [ids.amount]: 2.5 });
    expect(answersPayload(gravel, { [ids.amount]: 'dois' })).toEqual({ [ids.amount]: 'dois' });
    expect(answersPayload(gravel, {})).toBeUndefined();
  });

  it('sem o aceite obrigatório, a abertura não confere; com ele, confere', () => {
    const filled = { [ids.purpose]: ids.nivel, [ids.amount]: '2' };
    expect(openingErrors(opening(filled))).toEqual([{ field: ids.accept, code: 'required' }]);
    expect(openingErrors(opening({ ...filled, [ids.accept]: true }))).toEqual([]);
  });

  it('o erro de formato aparece já; o "falta preencher" espera', () => {
    const errors = openingErrors(
      opening({ [ids.amount]: '20', [ids.note]: 'longo demais', [ids.accept]: true }),
    );
    expect(liveError(errors, ids.amount)).toBe('out_of_range');
    expect(liveError(errors, ids.note)).toBe('too_long');
    expect(liveError(errors, ids.purpose)).toBeNull();
    const amount = answerFields(gravel)[1]!;
    expect(fieldErrorText(amount, 'out_of_range')).toBe('Informe um número de 1 a 10 caminhões.');
    expect(fieldErrorText(amount, 'invalid')).toBe('Informe um número inteiro.');
    expect(fieldErrorText(answerFields(gravel)[2]!, 'required')).toBe('Marque para enviar.');
  });

  it('mantém só as respostas que ainda cabem no formulário de agora', () => {
    const answers = {
      [ids.purpose]: ids.quintal,
      [ids.amount]: '3',
      [ids.accept]: true,
      gone: true,
    };
    expect(keepAnswers(gravel, answers)).toEqual({
      [ids.purpose]: ids.quintal,
      [ids.amount]: '3',
      [ids.accept]: true,
    });
    // A opção escolhida saiu da lista.
    const fewer = categoryOption({
      form: {
        ...gravelForm,
        fields: [
          {
            ...(gravelForm.fields[0] as Extract<CitizenForm['fields'][number], { type: 'select' }>),
            options: [{ id: ids.nivel, label: 'Nivelamento de lote' }],
          },
        ],
      },
    });
    expect(keepAnswers(fewer, answers)).toEqual({});
  });

  it('o select do problema tem a ordem cadastrada e "Outro" por último (RF-30)', () => {
    const two = categoryOption({
      problems: [
        { id: 'p1', name: 'Primeiro' },
        { id: 'p2', name: 'Segundo' },
      ],
    });
    expect(problemOptions(two).map((p) => p.name)).toEqual(['Primeiro', 'Segundo', 'Outro']);
    expect(problemOptions({ ...two, allowOther: false }).map((p) => p.id)).toEqual(['p1', 'p2']);
    expect(problemOptions(null)).toEqual([]);
  });

  it('tipos do cache antigo, sem formulário, ficam de fora até o próximo locate', () => {
    const { form: _form, ...old } = gravel;
    expect(withForms([old as CategoryOption, gravel])).toEqual([gravel]);
  });
});
