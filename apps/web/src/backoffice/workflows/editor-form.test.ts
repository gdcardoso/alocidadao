import { ApiError, ApiTimeoutError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  findGraphStructureIssues,
  type WorkflowStepInput,
  type WorkflowTemplateStep,
  type WorkflowTransitionInput,
} from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  DraftProblemsError,
  draftSaveProblems,
  findDraftProblems,
  findTemplateProblems,
  lockedFormItem,
  newStepItem,
  newTransitionItem,
  panelActionOf,
  patchTransition,
  renameStep,
  setPanelAction,
  toDraftSaveBody,
  toTemplateDefinition,
  type DraftFormState,
  type TemplateGraphState,
} from './editor-form';
import { generalProblem, type GraphProblem } from '../../workflow/builder/problems';

const DEPARTMENT_ID = '0b9f5a52-7c1e-4b8e-9d55-2f4f3b7a1c01';

function stepFields(name: string, overrides: Partial<WorkflowStepInput> = {}) {
  return {
    name,
    stepType: 'review' as const,
    departmentId: DEPARTMENT_ID,
    useCategoryDepartment: false,
    publicStatus: 'in_progress' as const,
    slaDays: 3,
    isInitial: false,
    visibleToCitizen: false,
    position: null,
    sortOrder: 0,
    ...overrides,
  };
}

function transitionFields(
  label: string,
  route: { from: string; to: string },
  overrides: Partial<WorkflowTransitionInput> = {},
) {
  return {
    label,
    fromStepKey: route.from,
    toStepKey: route.to,
    trigger: 'manual' as const,
    allowedActors: ['manager' as const],
    requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
    visibleToCitizen: false,
    autoAfterDays: null,
    sortOrder: 0,
    ...overrides,
  };
}

function savedStep(key: string, name: string, overrides: Partial<WorkflowStepInput> = {}) {
  return lockedFormItem<WorkflowStepInput>({ key, ...stepFields(name, overrides) }, `uid-${key}`);
}

function savedTransition(key: string, label: string, route: { from: string; to: string }) {
  return lockedFormItem<WorkflowTransitionInput>(
    { key, ...transitionFields(label, route) },
    `uid-${route.from}-${key}`,
  );
}

/** Rascunho válido: Triagem → Concluída. */
function validForm(): DraftFormState {
  return {
    name: 'Buraco na via',
    description: '',
    steps: [
      savedStep('triagem', 'Triagem', { isInitial: true }),
      savedStep('concluida', 'Concluída', {
        stepType: 'final',
        departmentId: null,
        publicStatus: 'completed',
        slaDays: null,
      }),
    ],
    transitions: [savedTransition('concluir', 'Concluir', { from: 'triagem', to: 'concluida' })],
  };
}

const messages = (problems: readonly GraphProblem[] | null) => problems?.map((p) => p.message);

describe('chave de item novo', () => {
  it('gera a chave da etapa nova a partir do nome, sem repetir as existentes', () => {
    const steps = [savedStep('vistoria', 'Vistoria')];

    const step = newStepItem<WorkflowStepInput>(steps, stepFields('Vistoria'));

    expect(step.key).toBe('vistoria_2');
    expect(step.keyLocked).toBe(false);
    expect(step.uid).not.toBe(steps[0]!.uid);
  });

  it('gera a chave da transição nova livre só entre as que saem da mesma etapa', () => {
    const transitions = [
      savedTransition('concluir', 'Concluir', { from: 'triagem', to: 'concluida' }),
      savedTransition('concluir', 'Concluir', { from: 'execucao', to: 'concluida' }),
    ];

    const fromTriage = newTransitionItem<WorkflowTransitionInput>(
      transitions,
      transitionFields('Concluir', { from: 'triagem', to: 'concluida' }),
    );
    const fromReview = newTransitionItem<WorkflowTransitionInput>(
      transitions,
      transitionFields('Concluir', { from: 'vistoria', to: 'concluida' }),
    );

    expect(fromTriage.key).toBe('concluir_2');
    expect(fromReview.key).toBe('concluir');
  });

  it('não repete chave depois de remover um item do meio', () => {
    const first = newStepItem<WorkflowStepInput>([], stepFields('Etapa 1'));
    const second = newStepItem<WorkflowStepInput>([first], stepFields('Etapa 2'));
    const third = newStepItem<WorkflowStepInput>([first, second], stepFields('Etapa 3'));
    const remaining = [first, third];

    const added = newStepItem<WorkflowStepInput>(remaining, stepFields('Etapa 3'));

    expect(remaining.map((s) => s.key)).toEqual(['etapa_1', 'etapa_3']);
    expect(added.key).toBe('etapa_3_2');
  });

  it('usa a chave padrão quando o nome não gera chave válida', () => {
    const step = newStepItem<WorkflowStepInput>([], stepFields('***'));
    const transition = newTransitionItem<WorkflowTransitionInput>(
      [],
      transitionFields('2', { from: 'triagem', to: 'concluida' }),
    );

    expect(step.key).toBe('etapa_1');
    expect(transition.key).toBe('acao_1');
  });
});

describe('renameStep', () => {
  it('etapa nova acompanha o nome e leva a chave para as transições', () => {
    const fresh = newStepItem<WorkflowStepInput>([], stepFields('Etapa 1'));
    const graph = {
      steps: [savedStep('triagem', 'Triagem'), fresh],
      transitions: [
        newTransitionItem<WorkflowTransitionInput>(
          [],
          transitionFields('Mandar', { from: 'triagem', to: fresh.key }),
        ),
        newTransitionItem<WorkflowTransitionInput>(
          [],
          transitionFields('Voltar', { from: fresh.key, to: 'triagem' }),
        ),
      ],
    };

    const next = renameStep(graph, 1, 'Execução do reparo');

    expect(next.steps[1]).toMatchObject({ name: 'Execução do reparo', key: 'execucao_do_reparo' });
    expect(next.steps[1]!.uid).toBe(fresh.uid);
    expect(next.transitions.map((t) => [t.fromStepKey, t.toStepKey])).toEqual([
      ['triagem', 'execucao_do_reparo'],
      ['execucao_do_reparo', 'triagem'],
    ]);
  });

  it('etapa salva muda só o nome', () => {
    const graph = {
      steps: [savedStep('triagem', 'Triagem')],
      transitions: [savedTransition('atribuir', 'Atribuir', { from: 'triagem', to: 'triagem' })],
    };

    const next = renameStep(graph, 0, 'Triagem da secretaria');

    expect(next.steps[0]).toMatchObject({ name: 'Triagem da secretaria', key: 'triagem' });
    expect(next.transitions).toBe(graph.transitions);
  });

  it('etapa nova não colide com outra etapa ao ser renomeada', () => {
    const graph = {
      steps: [
        savedStep('vistoria', 'Vistoria'),
        newStepItem<WorkflowStepInput>([], stepFields('X')),
      ],
      transitions: [],
    };

    expect(renameStep(graph, 1, 'Vistoria').steps[1]!.key).toBe('vistoria_2');
  });
});

describe('patchTransition', () => {
  const route = { from: 'triagem', to: 'concluida' };

  it('transição nova acompanha o rótulo', () => {
    const transitions = [
      newTransitionItem<WorkflowTransitionInput>([], transitionFields('X', route)),
    ];

    const next = patchTransition(transitions, 0, { label: 'Pedir vistoria' });

    expect(next[0]).toMatchObject({ label: 'Pedir vistoria', key: 'pedir_vistoria' });
  });

  it('transição nova gera a chave de novo no escopo da nova origem', () => {
    const transitions = [
      savedTransition('concluir', 'Concluir', { from: 'vistoria', to: 'concluida' }),
      newTransitionItem<WorkflowTransitionInput>([], transitionFields('Concluir', route)),
    ];
    expect(transitions[1]!.key).toBe('concluir');

    const next = patchTransition(transitions, 1, { fromStepKey: 'vistoria' });

    expect(next[1]).toMatchObject({ fromStepKey: 'vistoria', key: 'concluir_2' });
  });

  it('transição salva mantém a chave, mesmo trocando rótulo e origem', () => {
    const transitions = [savedTransition('publicar', 'Publicar', route)];

    const next = patchTransition(transitions, 0, { label: 'Mostrar ao cidadão', fromStepKey: 'x' });

    expect(next[0]).toMatchObject({ label: 'Mostrar ao cidadão', key: 'publicar' });
  });

  it('outras mudanças não mexem na chave', () => {
    const transitions = [
      newTransitionItem<WorkflowTransitionInput>([], transitionFields('Ok', route)),
    ];

    const next = patchTransition(transitions, 0, { toStepKey: 'triagem', autoAfterDays: 3 });

    expect(next[0]!.key).toBe(transitions[0]!.key);
  });
});

describe('corpo enviado à API', () => {
  it('não leva uid nem keyLocked e numera a ordem', () => {
    const body = toDraftSaveBody(validForm());

    for (const item of [...body.steps, ...body.transitions]) {
      expect(item).not.toHaveProperty('uid');
      expect(item).not.toHaveProperty('keyLocked');
    }
    expect(body.steps.map((s) => s.sortOrder)).toEqual([0, 1]);
    expect(body.description).toBeNull();
  });

  it('a definição de template também sai sem os campos do formulário', () => {
    const definition = toTemplateDefinition(validTemplate());

    expect(definition.steps[0]).not.toHaveProperty('uid');
    expect(definition.transitions[0]).not.toHaveProperty('keyLocked');
  });
});

describe('findDraftProblems', () => {
  it('rascunho válido não tem problemas', () => {
    expect(findDraftProblems(validForm())).toEqual([]);
  });

  it('cita o item e o campo em linguagem da tela', () => {
    const form = validForm();
    form.name = 'B';
    form.steps[0] = { ...form.steps[0]!, name: 'T', slaDays: 0 };
    form.steps[1] = { ...form.steps[1]!, key: 'Concluída' };
    form.transitions[0] = { ...form.transitions[0]!, label: 'C', allowedActors: [] };
    form.transitions.push({
      ...savedTransition('expirar', 'Expirar', { from: 'triagem', to: 'concluida' }),
      trigger: 'auto_timeout',
      autoAfterDays: 400,
    });

    const problems = messages(findDraftProblems(form));

    expect(problems).toEqual(
      expect.arrayContaining([
        'Nome do workflow: use de 2 a 80 caracteres.',
        'Etapa 1 ("T"): nome exibido: use de 2 a 80 caracteres.',
        'Etapa 1 ("T"): prazo: use um número inteiro de 1 a 365 dias.',
        expect.stringMatching(/^Etapa 2 \("Concluída"\): chave interna: /),
        'Transição 1 ("C"): rótulo do botão: use de 2 a 80 caracteres.',
        'Transição 1 ("C"): escolha ao menos um perfil autorizado.',
        'Transição 2 ("Expirar"): dias para a ação automática: use um número inteiro de 1 a 365.',
      ]),
    );
  });

  it('cita o item nos problemas de chave repetida e etapa inexistente', () => {
    const form = validForm();
    form.steps.push(savedStep('triagem', 'Triagem de novo'));
    form.transitions.push(
      savedTransition('concluir', 'Encerrar', { from: 'triagem', to: 'concluida' }),
      savedTransition('vistoriar', 'Vistoriar', { from: 'vistoria', to: 'execucao' }),
    );

    expect(messages(findDraftProblems(form))).toEqual([
      'Etapa 3 ("Triagem de novo"): tem a mesma chave interna da Etapa 1 ("Triagem"). Remova uma das duas.',
      'Transição 2 ("Encerrar"): tem a mesma chave da Transição 1 ("Concluir"), que sai da mesma etapa. Troque a etapa de origem, a ação do painel ou remova uma das duas.',
      'Transição 3 ("Vistoriar"): a etapa de origem não existe mais. Escolha outra.',
      'Transição 3 ("Vistoriar"): a etapa de destino não existe mais. Escolha outra.',
    ]);
  });

  it('cada problema aponta o cartão (e o campo, quando é um só)', () => {
    const form = validForm();
    form.steps.push({ ...savedStep('triagem', 'Triagem de novo'), uid: 'uid-repetida' });
    form.transitions.push(
      savedTransition('vistoriar', 'Vistoriar', { from: 'vistoria', to: 'execucao' }),
    );
    form.steps[0] = { ...form.steps[0]!, slaDays: 0 };

    const targets = findDraftProblems(form).map((p) => p.target);

    expect(targets).toEqual([
      { kind: 'step', uid: form.steps[0]!.uid, field: 'slaDays' },
      { kind: 'step', uid: form.steps[2]!.uid },
      { kind: 'transition', uid: form.transitions[1]!.uid, field: 'fromStepKey' },
      { kind: 'transition', uid: form.transitions[1]!.uid, field: 'toStepKey' },
    ]);
  });

  it('problema do formulário todo fica sem alvo', () => {
    const form = { ...validForm(), name: 'B' };

    expect(findDraftProblems(form)).toEqual([
      { message: 'Nome do workflow: use de 2 a 80 caracteres.', target: null },
    ]);
  });

  it('rascunho sem etapas pede ao menos uma', () => {
    const form = { ...validForm(), steps: [], transitions: [] };

    expect(messages(findDraftProblems(form))).toEqual(['Inclua ao menos uma etapa.']);
  });

  it('nenhuma mensagem expõe nome de campo do código', () => {
    const form = validForm();
    form.steps[0] = { ...form.steps[0]!, name: '', slaDays: 999, departmentId: 'x' };
    form.transitions[0] = { ...form.transitions[0]!, label: '', fromStepKey: 'X' };

    const text = findDraftProblems(form)
      .map((p) => p.message)
      .join('\n');

    expect(text).not.toMatch(/fromStepKey|toStepKey|slaDays|departmentId|allowedActors|Invalid/);
  });
});

function validTemplate(): TemplateGraphState {
  const step = (key: string, overrides: Partial<WorkflowTemplateStep>) =>
    lockedFormItem<WorkflowTemplateStep>({
      key,
      name: 'Triagem',
      stepType: 'review',
      stationRole: 'Secretaria de obras',
      publicStatus: 'in_progress',
      slaDays: 3,
      isInitial: false,
      visibleToCitizen: false,
      position: null,
      sortOrder: 0,
      ...overrides,
    });
  return {
    steps: [
      step('triagem', { isInitial: true }),
      step('concluida', {
        name: 'Concluída',
        stepType: 'final',
        stationRole: null,
        publicStatus: 'completed',
        slaDays: null,
      }),
    ],
    transitions: [
      lockedFormItem<WorkflowTransitionInput>({
        key: 'concluir',
        ...transitionFields('Concluir', { from: 'triagem', to: 'concluida' }),
      }),
    ],
  };
}

describe('findTemplateProblems', () => {
  it('template válido não tem problemas', () => {
    expect(findTemplateProblems(validTemplate())).toEqual([]);
  });

  it('traduz o papel do posto e os problemas estruturais', () => {
    const template = validTemplate();
    template.steps[0] = { ...template.steps[0]!, stationRole: 'O' };
    template.transitions.push(
      lockedFormItem<WorkflowTransitionInput>({
        key: 'concluir',
        ...transitionFields('Encerrar', { from: 'triagem', to: 'concluida' }),
      }),
    );

    const problems = messages(findTemplateProblems(template));

    expect(problems).toEqual([
      'Etapa 1 ("Triagem"): papel da secretaria: use de 2 a 60 caracteres.',
      'Transição 2 ("Encerrar"): tem a mesma chave da Transição 1 ("Concluir"), que sai da mesma etapa. Troque a etapa de origem, a ação do painel ou remova uma das duas.',
    ]);
  });
});

describe('draftSaveProblems', () => {
  it('lê os problemas achados antes de enviar', () => {
    expect(
      messages(
        draftSaveProblems(new DraftProblemsError([generalProblem('Etapa 1: nome.')]), validForm()),
      ),
    ).toEqual(['Etapa 1: nome.']);
  });

  it('o 422 da API cita o cartão com a mesma frase da conferência local', () => {
    const form = validForm();
    form.transitions.push(
      savedTransition('concluir', 'Encerrar', { from: 'triagem', to: 'concluida' }),
    );
    const local = findDraftProblems(form);
    const body = toDraftSaveBody(form);
    const error = new ApiError(422, {
      code: 'invalid_step_reference',
      issues: findGraphStructureIssues(body.steps, body.transitions),
    });

    expect(draftSaveProblems(error, form)).toEqual(local);
    expect(local[0]!.message).toMatch(
      /^Transição 2 \("Encerrar"\): tem a mesma chave da Transição 1/,
    );
  });

  it('issue da API sem a posição do item fica com a frase dela', () => {
    const error = new ApiError(422, {
      code: 'invalid_step_reference',
      issues: [{ code: 'duplicate_transition_key', message: 'Chave "acao_1" repetida.' }],
    });

    expect(messages(draftSaveProblems(error, validForm()))).toEqual(['Chave "acao_1" repetida.']);
  });

  it('nome de workflow repetido (409) vira problema do nome', () => {
    const error = new ApiError(409, { code: 'workflow_name_taken' });

    expect(messages(draftSaveProblems(error, validForm()))).toEqual([
      'Nome do workflow: já existe outro workflow com este nome nesta prefeitura. Escolha outro nome.',
    ]);
  });

  it('422 sem issues ainda explica o motivo', () => {
    const error = new ApiError(422, { code: 'invalid_step_reference' });

    expect(draftSaveProblems(error, validForm())?.[0]?.message).toMatch(
      /chaves de etapa repetidas/,
    );
  });

  it.each([
    ['400 do schema', new ApiError(400, { code: 'invalid_body' })],
    ['500', new ApiError(500, { code: 'internal_error' })],
    ['422 de outro motivo', new ApiError(422, { code: 'workflow_not_draft' })],
    ['409 de outro motivo', new ApiError(409, { code: 'draft_already_exists' })],
    ['sem rede', new TypeError('Failed to fetch')],
    ['tempo esgotado', new ApiTimeoutError()],
  ])('%s não tem problemas legíveis (fica a mensagem geral)', (_, error) => {
    expect(draftSaveProblems(error, validForm())).toBeNull();
  });
});

describe('ação do painel', () => {
  const route = { from: 'triagem', to: 'execucao' };

  it('sem ação, a chave nunca é uma das reservadas do painel', () => {
    const transitions = [
      newTransitionItem<WorkflowTransitionInput>([], transitionFields('Recusar', route)),
      newTransitionItem<WorkflowTransitionInput>([], transitionFields('Publicar', route)),
    ];

    expect(transitions.map((t) => t.key)).toEqual(['recusar_2', 'publicar_2']);
    expect(transitions.map(panelActionOf)).toEqual([null, null]);
  });

  it('escolher a ação fixa a chave reservada, e tirar volta para o rótulo', () => {
    const transitions = [
      newTransitionItem<WorkflowTransitionInput>(
        [],
        transitionFields('Atribuir a uma equipe', route),
      ),
    ];
    expect(transitions[0]!.key).toBe('atribuir_a_uma_equipe');

    const linked = setPanelAction(transitions, 0, 'atribuir');
    expect(linked[0]).toMatchObject({ key: 'atribuir', panelAction: 'atribuir' });
    expect(panelActionOf(linked[0]!)).toBe('atribuir');
    expect(patchTransition(linked, 0, { label: 'Mandar para a equipe' })[0]!.key).toBe('atribuir');

    expect(setPanelAction(linked, 0, null)[0]!.key).toBe('atribuir_a_uma_equipe');
  });

  it('transição salva não muda de ação e a ação vem da chave', () => {
    const transitions = [savedTransition('recusar', 'Recusar', route)];

    expect(setPanelAction(transitions, 0, 'atribuir')).toBe(transitions);
    expect(panelActionOf(transitions[0]!)).toBe('recusar');
  });

  it('a mesma ação duas vezes na mesma origem vira problema ao salvar', () => {
    const form = validForm();
    form.transitions.push(
      savedTransition('recusar', 'Recusar', { from: 'triagem', to: 'concluida' }),
    );
    form.transitions = setPanelAction(
      [
        ...form.transitions,
        newTransitionItem<WorkflowTransitionInput>(
          form.transitions,
          transitionFields('Negar', { from: 'triagem', to: 'concluida' }),
        ),
      ],
      2,
      'recusar',
    );

    expect(messages(findDraftProblems(form))).toEqual([
      'Transição 3 ("Negar"): tem a mesma chave da Transição 2 ("Recusar"), que sai da mesma etapa. Troque a etapa de origem, a ação do painel ou remova uma das duas.',
    ]);
  });

  it('o corpo enviado não leva a ação do painel, só a chave', () => {
    const form = validForm();
    form.transitions = setPanelAction(
      [
        newTransitionItem<WorkflowTransitionInput>(
          [],
          transitionFields('Recusar', { from: 'triagem', to: 'concluida' }),
        ),
      ],
      0,
      'recusar',
    );

    const [sent] = toDraftSaveBody(form).transitions;
    expect(sent).toMatchObject({ key: 'recusar' });
    expect(sent).not.toHaveProperty('panelAction');
  });
});
