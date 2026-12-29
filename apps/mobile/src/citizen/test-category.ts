import type { CategoryOption, CitizenForm } from '@alocidadao/shared';

/** Formulário de teste só com perguntas de sim/não, obrigatórias. */
export function yesNoForm(questions: readonly { id: string; text: string }[]): CitizenForm {
  return {
    photos: { mode: 'required', min: 1, max: 3 },
    description: { mode: 'optional' },
    location: { mode: 'required' },
    allowAnonymous: false,
    fields: questions.map((question) => ({
      id: question.id,
      type: 'yes_no' as const,
      label: question.text,
      required: true,
    })),
  };
}

/** Tipo (atividade liberada) de teste, como o locate entrega. */
export function categoryOption(overrides: Partial<CategoryOption> = {}): CategoryOption {
  return {
    id: '55555555-5555-4555-8555-555555555555',
    name: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    zones: ['urban'],
    mode: 'request',
    problems: [],
    allowOther: true,
    form: yesNoForm([]),
    ...overrides,
  };
}
