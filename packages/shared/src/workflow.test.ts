import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKFLOW_DEFINITION,
  WORKFLOW_KEY_MAX_LENGTH,
  WORKFLOW_KEY_REGEX,
  buildWorkflowKey,
  EMPTY_TRANSITION_REQUIREMENTS,
  findGraphStructureIssues,
  isPanelTransitionKey,
  transitionAllowsPhoto,
  PANEL_TRANSITION_KEYS,
  templateStationRoles,
  toCloneDefinition,
  validateWorkflowDefinition,
  validateWorkflowTemplateDefinition,
  type StationValidationInfo,
  type WorkflowDefinitionInput,
  type WorkflowTemplateDefinition,
} from './workflow.js';

const PREFEITURA_ID = '11111111-1111-4111-8111-111111111111';
const INFRA_ID = '22222222-2222-4222-8222-222222222222';
const OBRAS_ID = '33333333-3333-4333-8333-333333333333';
const INACTIVE_ID = '44444444-4444-4444-8444-444444444444';

const STATIONS: StationValidationInfo[] = [
  { id: PREFEITURA_ID, active: true, teamCount: 0 },
  { id: INFRA_ID, active: true, teamCount: 1 },
  { id: OBRAS_ID, active: true, teamCount: 2 },
  { id: INACTIVE_ID, active: false, teamCount: 1 },
];

/** Exemplo completo "Buraco na via" da especificação (3 postos, 7 etapas, desvios e voltas). */
function potholeWorkflow(): WorkflowDefinitionInput {
  return {
    steps: [
      {
        key: 'triagem',
        name: 'Triagem',
        stepType: 'review',
        departmentId: PREFEITURA_ID,
        useCategoryDepartment: false,
        publicStatus: 'open',
        slaDays: 2,
        isInitial: true,
        visibleToCitizen: false,
        position: null,
        sortOrder: 0,
      },
      {
        key: 'vistoria',
        name: 'Vistoria técnica',
        stepType: 'field',
        departmentId: INFRA_ID,
        useCategoryDepartment: false,
        publicStatus: 'in_progress',
        slaDays: 5,
        isInitial: false,
        visibleToCitizen: true,
        position: null,
        sortOrder: 1,
      },
      {
        key: 'orcamento',
        name: 'Aprovação de orçamento',
        stepType: 'review',
        departmentId: PREFEITURA_ID,
        useCategoryDepartment: false,
        publicStatus: 'in_progress',
        slaDays: 10,
        isInitial: false,
        visibleToCitizen: false,
        position: null,
        sortOrder: 2,
      },
      {
        key: 'execucao',
        name: 'Execução do reparo',
        stepType: 'field',
        departmentId: OBRAS_ID,
        useCategoryDepartment: false,
        publicStatus: 'in_progress',
        slaDays: 7,
        isInitial: false,
        visibleToCitizen: true,
        position: null,
        sortOrder: 3,
      },
      {
        key: 'revisao',
        name: 'Revisão da conclusão',
        stepType: 'review',
        departmentId: OBRAS_ID,
        useCategoryDepartment: false,
        publicStatus: 'in_progress',
        slaDays: 2,
        isInitial: false,
        visibleToCitizen: false,
        position: null,
        sortOrder: 4,
      },
      {
        key: 'confirmacao',
        name: 'Confirmação',
        stepType: 'citizen',
        departmentId: null,
        useCategoryDepartment: false,
        publicStatus: 'awaiting_confirmation',
        slaDays: 7,
        isInitial: false,
        visibleToCitizen: false,
        position: null,
        sortOrder: 5,
      },
      {
        key: 'concluida',
        name: 'Concluída',
        stepType: 'final',
        departmentId: null,
        useCategoryDepartment: false,
        publicStatus: 'completed',
        slaDays: null,
        isInitial: false,
        visibleToCitizen: false,
        position: null,
        sortOrder: 6,
      },
      {
        key: 'recusada',
        name: 'Recusada',
        stepType: 'final',
        departmentId: null,
        useCategoryDepartment: false,
        publicStatus: 'rejected',
        slaDays: null,
        isInitial: false,
        visibleToCitizen: false,
        position: null,
        sortOrder: 7,
      },
    ],
    transitions: [
      {
        key: 'recusar',
        label: 'Recusar',
        fromStepKey: 'triagem',
        toStepKey: 'recusada',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
        visibleToCitizen: true,
        autoAfterDays: null,
        sortOrder: 0,
      },
      {
        key: 'encaminhar_vistoria',
        label: 'Encaminhar para vistoria',
        fromStepKey: 'triagem',
        toStepKey: 'vistoria',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 1,
      },
      {
        key: 'devolver_triagem',
        label: 'Não é buraco, é rede de água',
        fromStepKey: 'vistoria',
        toStepKey: 'triagem',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 0,
      },
      {
        key: 'tapa_buraco',
        label: 'Precisa só tapa-buraco',
        fromStepKey: 'vistoria',
        toStepKey: 'execucao',
        trigger: 'field_complete',
        allowedActors: ['manager', 'tenant_admin', 'field_agent'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 1,
      },
      {
        key: 'recapeamento',
        label: 'Precisa recapeamento',
        fromStepKey: 'vistoria',
        toStepKey: 'orcamento',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 2,
      },
      {
        key: 'aprovar_orcamento',
        label: 'Aprovar orçamento',
        fromStepKey: 'orcamento',
        toStepKey: 'execucao',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 0,
      },
      {
        key: 'negar_orcamento',
        label: 'Negar orçamento',
        fromStepKey: 'orcamento',
        toStepKey: 'recusada',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
        visibleToCitizen: true,
        autoAfterDays: null,
        sortOrder: 1,
      },
      {
        key: 'impedimento',
        label: 'Impedimento',
        fromStepKey: 'execucao',
        toStepKey: 'vistoria',
        trigger: 'field_impediment',
        allowedActors: ['field_agent'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 0,
      },
      {
        key: 'concluir',
        label: 'Concluir',
        fromStepKey: 'execucao',
        toStepKey: 'revisao',
        trigger: 'field_complete',
        allowedActors: ['field_agent'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 1,
      },
      {
        key: 'pedir_ajuste',
        label: 'Pedir ajuste',
        fromStepKey: 'revisao',
        toStepKey: 'execucao',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 0,
      },
      {
        key: 'publicar',
        label: 'Publicar',
        fromStepKey: 'revisao',
        toStepKey: 'confirmacao',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: true,
        autoAfterDays: null,
        sortOrder: 1,
      },
      {
        key: 'contestar',
        label: 'Contestar',
        fromStepKey: 'confirmacao',
        toStepKey: 'triagem',
        trigger: 'citizen_contest',
        allowedActors: ['citizen'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 0,
      },
      {
        key: 'confirmar',
        label: 'Confirmar',
        fromStepKey: 'confirmacao',
        toStepKey: 'concluida',
        trigger: 'citizen_confirm',
        allowedActors: ['citizen'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: 1,
      },
      {
        key: 'auto_confirmar',
        label: 'Confirmação automática',
        fromStepKey: 'confirmacao',
        toStepKey: 'concluida',
        trigger: 'auto_timeout',
        allowedActors: ['system'],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        autoAfterDays: 7,
        sortOrder: 2,
      },
    ],
  };
}

describe('validateWorkflowDefinition', () => {
  it('accepts the default workflow when validated as default', () => {
    const result = validateWorkflowDefinition(DEFAULT_WORKFLOW_DEFINITION, {
      departments: STATIONS,
      isDefaultWorkflow: true,
    });
    expect(result).toEqual({ valid: true, issues: [] });
  });

  it('recusa foto em transição manual ligada a botão do painel (#11, BUG-02)', () => {
    const wf: WorkflowDefinitionInput = JSON.parse(JSON.stringify(DEFAULT_WORKFLOW_DEFINITION));
    const assign = wf.transitions.find((t) => t.key === 'atribuir')!;
    assign.requirements = { ...assign.requirements, photo: true };
    const result = validateWorkflowDefinition(wf, {
      departments: STATIONS,
      isDefaultWorkflow: true,
    });
    expect(result.valid).toBe(false);
    expect(result.issues).toContainEqual(
      expect.objectContaining({
        code: 'panel_action_photo',
        transitionKey: 'atribuir',
        stepKey: assign.fromStepKey,
      }),
    );
    // A conclusão em campo segue podendo exigir foto (não é botão do painel).
    expect(transitionAllowsPhoto({ key: 'concluir', trigger: 'field_complete' })).toBe(true);
    expect(transitionAllowsPhoto({ key: 'encaminhar', trigger: 'manual' })).toBe(true);
    expect(transitionAllowsPhoto({ key: 'publicar', trigger: 'manual' })).toBe(false);
  });

  it('rejects useCategoryDepartment on non-default workflows', () => {
    const result = validateWorkflowDefinition(DEFAULT_WORKFLOW_DEFINITION, {
      departments: STATIONS,
      isDefaultWorkflow: false,
    });
    expect(result.valid).toBe(false);
    expect(result.issues.some((i) => i.code === 'department_required')).toBe(true);
  });

  it('accepts the full 3-station pothole example workflow with loops', () => {
    const result = validateWorkflowDefinition(potholeWorkflow(), { departments: STATIONS });
    expect(result).toEqual({ valid: true, issues: [] });
  });

  it('requires exactly one initial step', () => {
    const wf = potholeWorkflow();
    wf.steps[0]!.isInitial = false;
    expect(
      validateWorkflowDefinition(wf, { departments: STATIONS }).issues.map((i) => i.code),
    ).toContain('initial_step_count');

    wf.steps[0]!.isInitial = true;
    wf.steps[1]!.isInitial = true;
    expect(
      validateWorkflowDefinition(wf, { departments: STATIONS }).issues.map((i) => i.code),
    ).toContain('initial_step_count');
  });

  it('requires a reachable final completed step and rejects unreachable steps', () => {
    const wf = potholeWorkflow();
    wf.steps.push({
      key: 'orfa',
      name: 'Etapa órfã',
      stepType: 'review',
      departmentId: PREFEITURA_ID,
      useCategoryDepartment: false,
      publicStatus: 'in_progress',
      slaDays: 1,
      isInitial: false,
      visibleToCitizen: false,
      position: null,
      sortOrder: 9,
    });
    wf.transitions.push({
      key: 'sair_orfa',
      label: 'Sair',
      fromStepKey: 'orfa',
      toStepKey: 'recusada',
      trigger: 'manual',
      allowedActors: ['tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    });
    const res1 = validateWorkflowDefinition(wf, { departments: STATIONS });
    expect(res1.valid).toBe(false);
    expect(res1.issues.some((i) => i.code === 'unreachable_step' && i.stepKey === 'orfa')).toBe(
      true,
    );

    // Removendo o caminho até "concluida"
    const noCompleted = potholeWorkflow();
    noCompleted.transitions = noCompleted.transitions.map((t) =>
      t.toStepKey === 'concluida' ? { ...t, toStepKey: 'recusada' } : t,
    );
    const res2 = validateWorkflowDefinition(noCompleted, { departments: STATIONS });
    expect(res2.issues.some((i) => i.code === 'no_reachable_completed_step')).toBe(true);
  });

  it('validates station existence, active flag, and team requirement for field steps', () => {
    const inactive = potholeWorkflow();
    inactive.steps[0]!.departmentId = INACTIVE_ID;
    expect(
      validateWorkflowDefinition(inactive, { departments: STATIONS }).issues.map((i) => i.code),
    ).toContain('department_inactive');

    const fieldWithoutTeam = potholeWorkflow();
    fieldWithoutTeam.steps[1]!.departmentId = PREFEITURA_ID; // teamCount === 0
    expect(
      validateWorkflowDefinition(fieldWithoutTeam, { departments: STATIONS }).issues.map(
        (i) => i.code,
      ),
    ).toContain('field_station_without_team');
  });

  it('requires confirm, contest and auto_timeout transitions on citizen steps', () => {
    const wf = potholeWorkflow();
    wf.transitions = wf.transitions.filter((t) => t.key !== 'auto_confirmar');
    const res = validateWorkflowDefinition(wf, { departments: STATIONS });
    expect(res.valid).toBe(false);
    expect(res.issues.some((i) => i.code === 'citizen_missing_triggers')).toBe(true);
  });

  it('requires field_complete trigger on field steps and rejects outgoing from final steps', () => {
    const wf = potholeWorkflow();
    wf.transitions = wf.transitions.filter(
      (t) => !(t.fromStepKey === 'execucao' && t.trigger === 'field_complete'),
    );
    wf.transitions.push({
      key: 'sair_final',
      label: 'Reabrir',
      fromStepKey: 'concluida',
      toStepKey: 'triagem',
      trigger: 'manual',
      allowedActors: ['tenant_admin'],
      requirements: EMPTY_TRANSITION_REQUIREMENTS,
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: 0,
    });
    const res = validateWorkflowDefinition(wf, { departments: STATIONS });
    expect(res.issues.map((i) => i.code)).toContain('field_missing_complete_trigger');
    expect(res.issues.map((i) => i.code)).toContain('final_step_has_outgoing');
  });
});

describe('validateWorkflowTemplateDefinition', () => {
  it('validates template using station roles and lists distinct roles', () => {
    const template: WorkflowTemplateDefinition = {
      steps: [
        {
          key: 'triagem',
          name: 'Triagem',
          stepType: 'review',
          stationRole: 'Posto central',
          publicStatus: 'open',
          slaDays: 2,
          isInitial: true,
          visibleToCitizen: false,
          position: null,
          sortOrder: 0,
        },
        {
          key: 'execucao',
          name: 'Execução',
          stepType: 'field',
          stationRole: 'Posto de obras',
          publicStatus: 'in_progress',
          slaDays: 5,
          isInitial: false,
          visibleToCitizen: true,
          position: null,
          sortOrder: 1,
        },
        {
          key: 'confirmacao',
          name: 'Confirmação',
          stepType: 'citizen',
          stationRole: null,
          publicStatus: 'awaiting_confirmation',
          slaDays: 7,
          isInitial: false,
          visibleToCitizen: false,
          position: null,
          sortOrder: 2,
        },
        {
          key: 'concluida',
          name: 'Concluída',
          stepType: 'final',
          stationRole: null,
          publicStatus: 'completed',
          slaDays: null,
          isInitial: false,
          visibleToCitizen: false,
          position: null,
          sortOrder: 3,
        },
      ],
      transitions: [
        {
          key: 'encaminhar',
          label: 'Encaminhar',
          fromStepKey: 'triagem',
          toStepKey: 'execucao',
          trigger: 'manual',
          allowedActors: ['manager', 'tenant_admin'],
          requirements: EMPTY_TRANSITION_REQUIREMENTS,
          visibleToCitizen: false,
          autoAfterDays: null,
          sortOrder: 0,
        },
        {
          key: 'concluir',
          label: 'Concluir',
          fromStepKey: 'execucao',
          toStepKey: 'confirmacao',
          trigger: 'field_complete',
          allowedActors: ['field_agent'],
          requirements: EMPTY_TRANSITION_REQUIREMENTS,
          visibleToCitizen: true,
          autoAfterDays: null,
          sortOrder: 0,
        },
        {
          key: 'confirmar',
          label: 'Confirmar',
          fromStepKey: 'confirmacao',
          toStepKey: 'concluida',
          trigger: 'citizen_confirm',
          allowedActors: ['citizen'],
          requirements: EMPTY_TRANSITION_REQUIREMENTS,
          visibleToCitizen: false,
          autoAfterDays: null,
          sortOrder: 0,
        },
        {
          key: 'contestar',
          label: 'Contestar',
          fromStepKey: 'confirmacao',
          toStepKey: 'triagem',
          trigger: 'citizen_contest',
          allowedActors: ['citizen'],
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true },
          visibleToCitizen: false,
          autoAfterDays: null,
          sortOrder: 1,
        },
        {
          key: 'auto_confirmar',
          label: 'Auto confirmar',
          fromStepKey: 'confirmacao',
          toStepKey: 'concluida',
          trigger: 'auto_timeout',
          allowedActors: ['system'],
          requirements: EMPTY_TRANSITION_REQUIREMENTS,
          visibleToCitizen: false,
          autoAfterDays: 7,
          sortOrder: 2,
        },
      ],
    };

    expect(validateWorkflowTemplateDefinition(template)).toEqual({ valid: true, issues: [] });
    expect(templateStationRoles(template)).toEqual(['Posto central', 'Posto de obras']);
  });
});

describe('findGraphStructureIssues', () => {
  it('reports the position of each item so the editor can name the card', () => {
    const steps = [{ key: 'triagem' }, { key: 'concluida' }, { key: 'triagem' }];
    const transitions = [
      { key: 'concluir', fromStepKey: 'triagem', toStepKey: 'concluida' },
      { key: 'concluir', fromStepKey: 'triagem', toStepKey: 'concluida' },
      { key: 'vistoriar', fromStepKey: 'vistoria', toStepKey: 'execucao' },
    ];

    expect(findGraphStructureIssues(steps, transitions)).toEqual([
      expect.objectContaining({ code: 'duplicate_step_key', stepIndex: 2, firstIndex: 0 }),
      expect.objectContaining({
        code: 'duplicate_transition_key',
        transitionIndex: 1,
        firstIndex: 0,
      }),
      expect.objectContaining({
        code: 'unknown_step_ref',
        transitionIndex: 2,
        missingRef: 'origin',
      }),
      expect.objectContaining({
        code: 'unknown_step_ref',
        transitionIndex: 2,
        missingRef: 'destination',
      }),
    ]);
  });

  it('returns nothing for a well-formed graph', () => {
    const wf = potholeWorkflow();
    expect(findGraphStructureIssues(wf.steps, wf.transitions)).toEqual([]);
  });

  it('flags repeated transition keys on the same origin step, but not on different steps', () => {
    const steps = [{ key: 'triagem' }, { key: 'execucao' }];
    const issues = findGraphStructureIssues(steps, [
      { key: 'acao_1', fromStepKey: 'triagem', toStepKey: 'execucao' },
      { key: 'acao_1', fromStepKey: 'triagem', toStepKey: 'execucao' },
      { key: 'acao_1', fromStepKey: 'execucao', toStepKey: 'triagem' },
    ]);
    expect(issues).toEqual([
      expect.objectContaining({
        code: 'duplicate_transition_key',
        stepKey: 'triagem',
        transitionKey: 'acao_1',
      }),
    ]);
  });

  it('flags repeated step keys and transitions pointing to missing steps', () => {
    const issues = findGraphStructureIssues(
      [{ key: 'triagem' }, { key: 'triagem' }],
      [{ key: 'encaminhar', fromStepKey: 'triagem', toStepKey: 'sumiu' }],
    );
    expect(issues.map((i) => i.code)).toEqual(['duplicate_step_key', 'unknown_step_ref']);
    expect(issues[1]?.message).toContain('"sumiu"');
  });

  it('flags transitions leaving from a missing step', () => {
    const issues = findGraphStructureIssues(
      [{ key: 'triagem' }],
      [{ key: 'encaminhar', fromStepKey: 'fantasma', toStepKey: 'triagem' }],
    );
    expect(issues).toEqual([
      expect.objectContaining({ code: 'unknown_step_ref', stepKey: 'fantasma' }),
    ]);
    expect(issues[0]?.message).toContain('origem inexistente "fantasma"');
  });
});

describe('buildWorkflowKey', () => {
  const build = (
    source: string,
    takenKeys: string[] = [],
    fallbackPrefix: 'etapa' | 'acao' = 'etapa',
  ) => buildWorkflowKey({ source, takenKeys, fallbackPrefix });

  it('removes accents, lowercases and joins words with "_"', () => {
    expect(build('Execução do reparo')).toBe('execucao_do_reparo');
    expect(build('Aprovação de orçamento')).toBe('aprovacao_de_orcamento');
  });

  it('turns spaces and symbols into a single "_" and trims them from the edges', () => {
    expect(build('  Encaminhar -> Obras!! ')).toBe('encaminhar_obras');
    expect(build('Devolver / triagem (2ª vez)')).toBe('devolver_triagem_2a_vez');
  });

  it('falls back to a numbered key when the name has no usable letters', () => {
    expect(build('!!!')).toBe('etapa_1');
    expect(build('2024', [], 'acao')).toBe('acao_1');
    expect(build('', ['acao_1', 'acao_2'], 'acao')).toBe('acao_3');
  });

  it('adds a numeric suffix when the key is already taken', () => {
    expect(build('Triagem', ['triagem'])).toBe('triagem_2');
    expect(build('Triagem', ['triagem', 'triagem_2'])).toBe('triagem_3');
  });

  it('keeps long keys within the limit, including the suffix', () => {
    const longName = 'Vistoria técnica da equipe de infraestrutura urbana e saneamento básico';
    const first = build(longName);
    const second = build(longName, [first]);
    expect(first).toHaveLength(WORKFLOW_KEY_MAX_LENGTH);
    expect(second).toHaveLength(WORKFLOW_KEY_MAX_LENGTH);
    expect(second.endsWith('_2')).toBe(true);
    expect(second).not.toBe(first);
  });

  it('never ends a truncated key with "_" nor doubles it before the suffix', () => {
    const cutAtSpace = build(`${'a'.repeat(49)} bc`);
    expect(cutAtSpace).toBe('a'.repeat(49));
    const base = `${'a'.repeat(47)}_b`;
    const suffixed = build(base, [base]);
    expect(suffixed).toBe(`${'a'.repeat(47)}_2`);
  });

  it('always returns a key accepted by the workflow key format', () => {
    const samples = ['Ã', 'É bom', 'ação', '_x_', 'Ok', 'ß', 'Ñandú 99', '  ', 'a'];
    for (const sample of samples) {
      expect(build(sample)).toMatch(WORKFLOW_KEY_REGEX);
    }
  });
});

describe('PANEL_TRANSITION_KEYS', () => {
  it('todas existem no Fluxo padrão, que é o fluxo ligado aos botões do painel', () => {
    const defaultKeys = new Set(DEFAULT_WORKFLOW_DEFINITION.transitions.map((t) => t.key));

    expect(PANEL_TRANSITION_KEYS.filter((key) => !defaultKeys.has(key))).toEqual([]);
    expect(isPanelTransitionKey('atribuir')).toBe(true);
    expect(isPanelTransitionKey('concluir')).toBe(false);
  });
});

describe('toCloneDefinition', () => {
  it('tira o posto da categoria e mantém o resto da definição', () => {
    const clone = toCloneDefinition(DEFAULT_WORKFLOW_DEFINITION);

    expect(clone.steps.some((s) => s.useCategoryDepartment)).toBe(false);
    DEFAULT_WORKFLOW_DEFINITION.steps.forEach((original, index) => {
      const copy = clone.steps[index]!;
      if (original.useCategoryDepartment) {
        expect(copy).toEqual({ ...original, useCategoryDepartment: false, departmentId: null });
      } else {
        expect(copy).toEqual(original);
      }
    });
    expect(clone.transitions).toEqual(DEFAULT_WORKFLOW_DEFINITION.transitions);
  });

  it('mantém o posto escolhido e não altera a definição original', () => {
    const departmentId = STATIONS[0]!.id;
    const original: WorkflowDefinitionInput = {
      ...DEFAULT_WORKFLOW_DEFINITION,
      steps: DEFAULT_WORKFLOW_DEFINITION.steps.map((s) =>
        s.useCategoryDepartment ? { ...s, useCategoryDepartment: false, departmentId } : s,
      ),
    };
    const before = JSON.parse(JSON.stringify(original)) as WorkflowDefinitionInput;

    const clone = toCloneDefinition(original);
    expect(clone.steps).toEqual(original.steps);

    // Alterar a cópia não pode mexer no original (posição, perfis e exigências são objetos).
    clone.steps.find((s) => s.position)!.position!.x += 500;
    clone.transitions[0]!.allowedActors.push('citizen');
    clone.transitions[0]!.requirements.comment = true;
    expect(original).toEqual(before);
  });

  it('a cópia do Fluxo padrão só pede os postos ao validar', () => {
    const result = validateWorkflowDefinition(toCloneDefinition(DEFAULT_WORKFLOW_DEFINITION), {
      departments: STATIONS,
      isDefaultWorkflow: false,
    });

    expect(result.valid).toBe(false);
    expect(new Set(result.issues.map((i) => i.code))).toEqual(new Set(['department_required']));
  });
});
