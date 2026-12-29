import { describe, expect, it } from 'vitest';
import {
  ACTIVITY_ICON_KEYS,
  PROBLEM_OTHER,
  catalogNameKey,
  citizenActivityVisible,
  displayAnswers,
  formDefinitionSchema,
  formSnapshot,
  preselectedProblem,
  requestOpeningView,
  problemSnapshot,
  snapshotHasRisk,
  toCitizenForm,
  validateOpening,
  type FormDefinition,
  type OpeningInput,
} from './activity-catalog.js';
import {
  LEGACY_CATEGORY_MAP,
  LEGACY_FALLBACK,
  SEED_ACTIVITIES,
  SEED_FORMS,
  SEED_GROUPS,
  SEED_RISK_PROBLEMS,
  seedProblemNames,
} from './activity-catalog-seed.js';

const YES_NO = '11111111-1111-4111-8111-111111111111';
const TEXT = '22222222-2222-4222-8222-222222222222';
const NUMBER = '33333333-3333-4333-8333-333333333333';
const SELECT = '44444444-4444-4444-8444-444444444444';
const OPT_A = '55555555-5555-4555-8555-555555555555';
const OPT_RISK = '66666666-6666-4666-8666-666666666666';
const CHECK = '77777777-7777-4777-8777-777777777777';
const LINK = '88888888-8888-4888-8888-888888888888';
const PROBLEM = '99999999-9999-4999-8999-999999999999';

const FORM: FormDefinition = {
  photos: { mode: 'required', min: 1, max: 3 },
  description: { mode: 'optional' },
  location: { mode: 'required' },
  allowAnonymous: true,
  fields: [
    { id: YES_NO, type: 'yes_no', label: 'No meio da pista?', required: false, riskOnYes: true },
    { id: TEXT, type: 'text', label: 'Referência', required: true, maxLength: 10 },
    {
      id: NUMBER,
      type: 'number',
      label: 'Caçambas',
      required: false,
      min: 1,
      max: 5,
      unit: 'caçambas',
      integer: true,
    },
    {
      id: SELECT,
      type: 'select',
      label: 'Situação',
      required: true,
      options: [
        { id: OPT_A, label: 'Com dificuldade', risk: false },
        { id: OPT_RISK, label: 'Bloqueado', risk: true },
      ],
    },
    { id: CHECK, type: 'checkbox', label: 'Aceito a vistoria', required: true },
    { id: LINK, type: 'link', label: 'Segunda via' },
  ],
};

function opening(overrides: Partial<OpeningInput> = {}): OpeningInput {
  return {
    form: FORM,
    problems: [{ id: PROBLEM }],
    allowOther: true,
    problemId: PROBLEM,
    description: undefined,
    photoCount: 1,
    answers: { [TEXT]: 'Fazenda', [SELECT]: OPT_A, [CHECK]: true },
    anonymous: undefined,
    ...overrides,
  };
}

function fieldsWithError(input: OpeningInput) {
  const result = validateOpening(input);
  return result.ok ? [] : result.errors.map((error) => `${error.field}:${error.code}`);
}

describe('formulário: esquema', () => {
  it('aceita o formulário com todos os tipos de campo', () => {
    expect(formDefinitionSchema.safeParse(FORM).success).toBe(true);
  });

  it('confere as regras de fotos', () => {
    const photos = (value: FormDefinition['photos']) =>
      formDefinitionSchema.safeParse({ ...FORM, photos: value }).success;
    expect(photos({ mode: 'required', min: 0, max: 3 })).toBe(false);
    expect(photos({ mode: 'required', min: 2, max: 1 })).toBe(false);
    expect(photos({ mode: 'optional', min: 1, max: 3 })).toBe(false);
    expect(photos({ mode: 'optional', min: 0, max: 0 })).toBe(false);
    expect(photos({ mode: 'hidden', min: 0, max: 3 })).toBe(false);
    expect(photos({ mode: 'hidden', min: 0, max: 0 })).toBe(true);
    expect(photos({ mode: 'required', min: 1, max: 4 })).toBe(false);
  });

  it('recusa ids repetidos, opções repetidas e lista com menos de duas opções', () => {
    const [yesNo] = FORM.fields;
    expect(formDefinitionSchema.safeParse({ ...FORM, fields: [yesNo, yesNo] }).success).toBe(false);
    const select = FORM.fields[3]!;
    if (select.type !== 'select') throw new Error('select');
    const repeated = {
      ...select,
      options: [select.options[0]!, { ...select.options[1]!, label: 'com  dificuldade' }],
    };
    expect(formDefinitionSchema.safeParse({ ...FORM, fields: [repeated] }).success).toBe(false);
    const single = { ...select, options: [select.options[0]!] };
    expect(formDefinitionSchema.safeParse({ ...FORM, fields: [single] }).success).toBe(false);
  });
});

describe('abertura: validação', () => {
  it('aceita a abertura completa e normaliza os valores', () => {
    const result = validateOpening(
      opening({ answers: { [TEXT]: '  Fazenda ', [SELECT]: OPT_A, [CHECK]: true } }),
    );
    expect(result).toEqual({
      ok: true,
      values: { [TEXT]: 'Fazenda', [SELECT]: OPT_A, [CHECK]: true },
    });
  });

  it('exige o problema, e só aceita um da atividade ou "Outro" quando permitido', () => {
    expect(fieldsWithError(opening({ problemId: undefined }))).toEqual(['problem:required']);
    expect(fieldsWithError(opening({ problemId: OPT_A }))).toEqual(['problem:invalid']);
    expect(fieldsWithError(opening({ problemId: PROBLEM_OTHER, allowOther: false }))).toContain(
      'problem:not_allowed',
    );
  });

  it('"Outro" obriga a descrição, mesmo com a descrição oculta', () => {
    expect(fieldsWithError(opening({ problemId: PROBLEM_OTHER }))).toEqual([
      'description:required',
    ]);
    const hidden = { ...FORM, description: { mode: 'hidden' as const } };
    expect(fieldsWithError(opening({ form: hidden, problemId: PROBLEM_OTHER }))).toEqual([
      'description:required',
    ]);
    expect(
      validateOpening(opening({ form: hidden, problemId: PROBLEM_OTHER, description: 'Cano' })).ok,
    ).toBe(true);
    expect(fieldsWithError(opening({ form: hidden, description: 'Cano' }))).toEqual([
      'description:not_allowed',
    ]);
  });

  it('confere as fotos contra o formulário', () => {
    expect(fieldsWithError(opening({ photoCount: 0 }))).toEqual(['photos:required']);
    expect(fieldsWithError(opening({ photoCount: 4 }))).toEqual(['photos:too_many']);
    const two = { ...FORM, photos: { mode: 'required' as const, min: 2, max: 3 } };
    expect(fieldsWithError(opening({ form: two, photoCount: 1 }))).toEqual(['photos:too_few']);
    const hidden = { ...FORM, photos: { mode: 'hidden' as const, min: 0, max: 0 } };
    expect(fieldsWithError(opening({ form: hidden, photoCount: 1 }))).toEqual([
      'photos:not_allowed',
    ]);
    expect(validateOpening(opening({ form: hidden, photoCount: 0 })).ok).toBe(true);
  });

  it('confere cada tipo de campo', () => {
    const base = { [TEXT]: 'Fazenda', [SELECT]: OPT_A, [CHECK]: true };
    expect(fieldsWithError(opening({ answers: { ...base, [TEXT]: 'x'.repeat(11) } }))).toEqual([
      `${TEXT}:too_long`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [TEXT]: '  ' } }))).toEqual([
      `${TEXT}:required`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [NUMBER]: 6 } }))).toEqual([
      `${NUMBER}:out_of_range`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [NUMBER]: 2.5 } }))).toEqual([
      `${NUMBER}:invalid`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [SELECT]: PROBLEM } }))).toEqual([
      `${SELECT}:invalid`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [CHECK]: false } }))).toEqual([
      `${CHECK}:required`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [YES_NO]: 'sim' } }))).toEqual([
      `${YES_NO}:invalid`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [LINK]: 'x' } }))).toEqual([
      `${LINK}:unknown`,
    ]);
    expect(fieldsWithError(opening({ answers: { ...base, [PROBLEM]: true } }))).toEqual([
      `${PROBLEM}:unknown`,
    ]);
  });

  it('anonimato só quando o formulário permite', () => {
    expect(validateOpening(opening({ anonymous: true })).ok).toBe(true);
    const closed = { ...FORM, allowAnonymous: false };
    expect(fieldsWithError(opening({ form: closed, anonymous: true }))).toEqual([
      'anonymous:not_allowed',
    ]);
  });

  it('opção única sem "Outro" já vem marcada', () => {
    expect(preselectedProblem([{ id: PROBLEM }], false)).toBe(PROBLEM);
    expect(preselectedProblem([{ id: PROBLEM }], true)).toBeUndefined();
    expect(preselectedProblem([{ id: PROBLEM }, { id: OPT_A }], false)).toBeUndefined();
  });
});

describe('abertura: cópia e risco', () => {
  const form = { id: OPT_A, name: 'Teste', definition: FORM };

  it('marca o risco pela pergunta, pela opção e pelo problema', () => {
    const plain = formSnapshot(form, { [YES_NO]: false, [SELECT]: OPT_A });
    expect(snapshotHasRisk(problemSnapshot({ id: PROBLEM, name: 'P', risk: false }), plain)).toBe(
      false,
    );
    expect(snapshotHasRisk(null, formSnapshot(form, { [YES_NO]: true }))).toBe(true);
    expect(snapshotHasRisk(null, formSnapshot(form, { [SELECT]: OPT_RISK }))).toBe(true);
    expect(snapshotHasRisk(problemSnapshot({ id: PROBLEM, name: 'P', risk: true }), plain)).toBe(
      true,
    );
    expect(problemSnapshot(PROBLEM_OTHER)).toEqual({
      id: null,
      name: 'Outro',
      risk: false,
      other: true,
    });
  });

  it('formata as respostas na ordem do formulário, sem link nem campo vazio', () => {
    const snapshot = formSnapshot(form, {
      [CHECK]: true,
      [SELECT]: OPT_RISK,
      [NUMBER]: 3,
      [YES_NO]: true,
      [TEXT]: 'Fazenda',
    });
    expect(displayAnswers(snapshot).map((item) => [item.label, item.display, item.risk])).toEqual([
      ['No meio da pista?', 'Sim', true],
      ['Referência', 'Fazenda', false],
      ['Caçambas', '3 caçambas', false],
      ['Situação', 'Bloqueado', true],
      ['Aceito a vistoria', 'Confirmado', false],
    ]);
    expect(displayAnswers(null)).toEqual([]);
  });

  it('o formulário do cidadão não leva risco e só leva link com URL', () => {
    const citizen = toCitizenForm(FORM, {});
    expect(citizen.fields.map((field) => field.type)).not.toContain('link');
    expect(JSON.stringify(citizen)).not.toContain('risk');
    const withLink = toCitizenForm(FORM, { [LINK]: 'https://prefeitura.gov.br/iptu' });
    expect(withLink.fields.at(-1)).toMatchObject({
      type: 'link',
      url: 'https://prefeitura.gov.br/iptu',
    });
  });
});

describe('abertura: o que painel, agente e cidadão mostram', () => {
  const form = { id: OPT_A, name: 'Teste', definition: FORM };

  it('junta as perguntas antigas e o formulário, com o problema', () => {
    const view = requestOpeningView({
      answers: [
        { questionId: YES_NO, text: 'Está no meio da pista?', risk: true, answer: true },
        { questionId: TEXT, text: 'Causou acidente?', risk: true, answer: false },
      ],
      problem: problemSnapshot({ id: PROBLEM, name: 'Buraco', risk: false }),
      form: formSnapshot(form, { [SELECT]: OPT_RISK }),
    });
    expect(view.problem).toEqual({ name: 'Buraco', other: false });
    expect(view.answers).toEqual([
      { label: 'Está no meio da pista?', type: 'yes_no', display: 'Sim', risk: true },
      // "Não" numa pergunta de risco não marca risco.
      { label: 'Causou acidente?', type: 'yes_no', display: 'Não', risk: false },
      { label: 'Situação', type: 'select', display: 'Bloqueado', risk: true },
    ]);
  });

  it('sem cópia (solicitação antiga sem respostas), nada a mostrar', () => {
    expect(requestOpeningView({})).toEqual({ problem: null, answers: [] });
    expect(requestOpeningView(null)).toEqual({ problem: null, answers: [] });
    expect(requestOpeningView({ problem: problemSnapshot(PROBLEM_OTHER) }).problem).toEqual({
      name: 'Outro',
      other: true,
    });
  });

  it('"só link" sem link com URL não aparece no app; com URL, aparece', () => {
    const noLink = toCitizenForm(FORM, {});
    const withLink = toCitizenForm(FORM, { [LINK]: 'https://prefeitura.gov.br/iptu' });
    expect(citizenActivityVisible({ mode: 'link_only', form: noLink })).toBe(false);
    expect(citizenActivityVisible({ mode: 'link_only', form: withLink })).toBe(true);
    expect(citizenActivityVisible({ mode: 'request', form: noLink })).toBe(true);
  });
});

describe('catálogo inicial (Anexos A, B e C)', () => {
  const groups = new Set(SEED_GROUPS.map((group) => group.name));
  const forms = new Set(SEED_FORMS.map((form) => form.name));

  it('tem 11 categorias internas, 10 formulários válidos (um padrão) e 39 atividades', () => {
    expect(SEED_GROUPS).toHaveLength(11);
    expect(SEED_FORMS).toHaveLength(10);
    expect(SEED_FORMS.filter((form) => form.isDefault).map((form) => form.name)).toEqual([
      'Padrão',
    ]);
    for (const form of SEED_FORMS) {
      expect(formDefinitionSchema.safeParse(form.definition).success, form.name).toBe(true);
    }
    expect(SEED_ACTIVITIES).toHaveLength(39);
  });

  it('cada atividade tem categoria, formulário, ícone, zona e problemas válidos', () => {
    const names = new Set<string>();
    for (const activity of SEED_ACTIVITIES) {
      const key = catalogNameKey(activity.name);
      expect(names.has(key), activity.name).toBe(false);
      names.add(key);
      expect(groups.has(activity.group), activity.name).toBe(true);
      expect(forms.has(activity.form), activity.name).toBe(true);
      expect(ACTIVITY_ICON_KEYS.has(activity.icon), activity.name).toBe(true);
      expect(activity.zones.length, activity.name).toBeGreaterThan(0);
      expect(activity.problems.length, activity.name).toBeGreaterThan(0);
      expect(new Set(activity.problems.map(catalogNameKey)).size, activity.name).toBe(
        activity.problems.length,
      );
      expect(activity.clusterRadiusM).toBeGreaterThanOrEqual(0);
      expect(activity.clusterRadiusM).toBeLessThanOrEqual(1000);
    }
  });

  it('atividade de opção única começa sem "Outro"', () => {
    for (const activity of SEED_ACTIVITIES.filter((item) => item.problems.length === 1)) {
      expect(activity.allowOther, activity.name).toBe(false);
    }
  });

  it('reaproveita problemas entre atividades e marca os de risco', () => {
    const problems = seedProblemNames();
    expect(new Set(problems.map(catalogNameKey)).size).toBe(problems.length);
    const usage = (name: string) =>
      SEED_ACTIVITIES.filter((activity) => activity.problems.includes(name)).length;
    expect(usage('Árvore caída')).toBe(2);
    expect(usage('Lâmpada queimada')).toBe(2);
    expect(usage('Bueiro ou boca de lobo entupido')).toBe(2);
    for (const risky of SEED_RISK_PROBLEMS) expect(problems, risky).toContain(risky);
  });

  it('as zonas: Ouvidoria nas duas, as demais na própria', () => {
    const both = SEED_ACTIVITIES.filter((activity) => activity.zones.length === 2);
    expect(both.map((activity) => activity.group)).toEqual([
      'Ouvidoria Geral e Serviços Administrativos',
      'Ouvidoria Geral e Serviços Administrativos',
      'Ouvidoria Geral e Serviços Administrativos',
    ]);
    expect(SEED_ACTIVITIES.filter((activity) => activity.zones[0] === 'rural')).toHaveLength(16);
  });

  it('o destino das categorias antigas aponta para atividades e problemas do catálogo', () => {
    for (const target of [...Object.values(LEGACY_CATEGORY_MAP), LEGACY_FALLBACK]) {
      const activity = SEED_ACTIVITIES.find((item) => item.name === target.activity);
      expect(activity, target.activity).toBeDefined();
      if (target.problem === null) expect(activity?.allowOther, target.activity).toBe(true);
      else expect(activity?.problems, target.activity).toContain(target.problem);
    }
  });
});
