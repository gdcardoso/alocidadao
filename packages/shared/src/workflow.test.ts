import { describe, expect, it } from 'vitest';
import {
  DEFAULT_WORKFLOW_DEFINITION,
  EMPTY_TRANSITION_REQUIREMENTS,
  templateStationRoles,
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
