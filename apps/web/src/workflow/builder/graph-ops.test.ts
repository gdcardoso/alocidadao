import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type WorkflowStepInput,
  type WorkflowTemplateStep,
  type WorkflowTransitionInput,
} from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  lockedFormItem,
  newTransitionItem,
  type FormGraph,
} from '../../backoffice/workflows/editor-form';
import {
  addExit,
  anchorOf,
  copyName,
  duplicateStep,
  itemByUid,
  linkedTransitionCount,
  removeStep,
  removeTransition,
  uidByAnchor,
} from './graph-ops';

type Graph = FormGraph<WorkflowStepInput, WorkflowTransitionInput>;

const step = (key: string, name: string, extra: Partial<WorkflowStepInput> = {}) =>
  lockedFormItem<WorkflowStepInput>(
    {
      key,
      name,
      stepType: 'review',
      departmentId: '0b9f5a52-7c1e-4b8e-9d55-2f4f3b7a1c01',
      useCategoryDepartment: false,
      publicStatus: 'in_progress',
      slaDays: 3,
      isInitial: false,
      visibleToCitizen: true,
      position: { x: 10, y: 20 },
      sortOrder: 0,
      ...extra,
    },
    `uid-${key}`,
  );

const transitionFields = (label: string, from: string, to: string) => ({
  label,
  fromStepKey: from,
  toStepKey: to,
  trigger: 'manual' as const,
  allowedActors: ['manager' as const],
  requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
  visibleToCitizen: false,
  autoAfterDays: null,
  sortOrder: 0,
});

const transition = (key: string, label: string, from: string, to: string) =>
  lockedFormItem<WorkflowTransitionInput>(
    { key, ...transitionFields(label, from, to) },
    `uid-${from}-${key}`,
  );

function graph(): Graph {
  return {
    steps: [
      step('triagem', 'Triagem', { isInitial: true }),
      step('vistoria', 'Vistoria'),
      step('concluida', 'Concluída', { stepType: 'final', publicStatus: 'completed' }),
    ],
    transitions: [
      transition('vistoriar', 'Vistoriar', 'triagem', 'vistoria'),
      transition('concluir', 'Concluir', 'vistoria', 'concluida'),
      transition('voltar', 'Voltar', 'vistoria', 'triagem'),
    ],
  };
}

describe('duplicateStep', () => {
  it('copia os dados logo depois da original, com "(cópia)" e chave nova', () => {
    const original = graph();
    const result = duplicateStep(original, 'uid-vistoria')!;

    const copy = result.graph.steps[2]!;
    expect(result.graph.steps.map((s) => s.name)).toEqual([
      'Triagem',
      'Vistoria',
      'Vistoria (cópia)',
      'Concluída',
    ]);
    expect(copy.uid).toBe(result.copyUid);
    expect(copy).toMatchObject({
      stepType: 'review',
      departmentId: original.steps[1]!.departmentId,
      publicStatus: 'in_progress',
      slaDays: 3,
      visibleToCitizen: true,
      keyLocked: false,
    });
    expect(copy.key).not.toBe('vistoria');
    expect(copy.key).toMatch(/^[a-z][a-z0-9_]*$/);
  });

  it('não leva as transições, a marca de etapa inicial nem a posição', () => {
    const original = graph();
    const result = duplicateStep(original, 'uid-triagem')!;
    const copy = result.graph.steps[1]!;

    expect(copy.isInitial).toBe(false);
    expect(copy.position).toBeNull();
    expect(result.graph.transitions).toEqual(original.transitions);
    expect(result.graph.steps[0]!.isInitial).toBe(true);
  });

  it('duas cópias seguidas da mesma etapa têm chaves diferentes', () => {
    const first = duplicateStep(graph(), 'uid-vistoria')!;
    const second = duplicateStep(first.graph, 'uid-vistoria')!;
    const keys = second.graph.steps.map((s) => s.key);

    expect(new Set(keys).size).toBe(keys.length);
  });

  it('não muda o grafo recebido e ignora uid desconhecido', () => {
    const original = graph();
    duplicateStep(original, 'uid-vistoria');

    expect(original.steps).toHaveLength(3);
    expect(duplicateStep(original, 'nao-existe')).toBeNull();
  });
});

describe('duplicateStep no modelo de workflow', () => {
  it('copia o papel do posto e vale para a etapa do modelo', () => {
    const templateStep = lockedFormItem<WorkflowTemplateStep>(
      {
        key: 'vistoria',
        name: 'Vistoria',
        stepType: 'field',
        stationRole: 'Fiscalização',
        publicStatus: 'in_progress',
        slaDays: 5,
        isInitial: true,
        visibleToCitizen: false,
        position: null,
        sortOrder: 0,
      },
      'uid-modelo',
    );
    const result = duplicateStep<WorkflowTemplateStep, WorkflowTransitionInput>(
      { steps: [templateStep], transitions: [] },
      'uid-modelo',
    )!;

    expect(result.graph.steps[1]).toMatchObject({
      name: 'Vistoria (cópia)',
      stationRole: 'Fiscalização',
      stepType: 'field',
      slaDays: 5,
      isInitial: false,
    });
  });
});

describe('copyName', () => {
  it('cabe no limite do nome', () => {
    expect(copyName('a'.repeat(80))).toHaveLength(80);
    expect(copyName('a'.repeat(80)).endsWith(' (cópia)')).toBe(true);
    expect(copyName('  Vistoria ')).toBe('Vistoria (cópia)');
  });
});

describe('addExit', () => {
  it('cria a transição da etapa de origem para a de destino', () => {
    const result = addExit(graph(), 'uid-triagem', 'uid-concluida', (g, from, to) =>
      newTransitionItem<WorkflowTransitionInput>(
        g.transitions,
        transitionFields('Encerrar', from, to),
      ),
    )!;

    const created = result.graph.transitions.at(-1)!;
    expect(created).toMatchObject({
      fromStepKey: 'triagem',
      toStepKey: 'concluida',
      label: 'Encerrar',
    });
    expect(created.uid).toBe(result.transitionUid);
    expect(result.graph.transitions).toHaveLength(4);
  });

  it('etapa desconhecida não cria nada', () => {
    expect(
      addExit(graph(), 'uid-triagem', 'nao-existe', () => {
        throw new Error('não deveria montar');
      }),
    ).toBeNull();
  });
});

describe('linkedTransitionCount', () => {
  it('conta as que saem e as que chegam', () => {
    expect(linkedTransitionCount(graph(), 'uid-vistoria')).toBe(3);
    expect(linkedTransitionCount(graph(), 'uid-concluida')).toBe(1);
    expect(linkedTransitionCount(graph(), 'nao-existe')).toBe(0);
  });
});

describe('itemByUid', () => {
  it('acha etapa e transição com a posição', () => {
    expect(itemByUid(graph(), 'step', 'uid-vistoria')?.index).toBe(1);
    expect(itemByUid(graph(), 'transition', 'uid-vistoria-voltar')?.index).toBe(2);
    expect(itemByUid(graph(), 'step', 'uid-vistoria-voltar')).toBeNull();
  });
});

describe('anchorOf e uidByAnchor', () => {
  /** O mesmo grafo com ids novos, como volta da API depois de salvar. */
  const reloaded = (): Graph => {
    const g = graph();
    return {
      steps: g.steps.map((s) => ({ ...s, uid: `novo-${s.uid}` })),
      transitions: g.transitions.map((t) => ({ ...t, uid: `novo-${t.uid}` })),
    };
  };

  it('reencontra etapa e transição pela chave depois de os ids mudarem', () => {
    const stepAnchor = anchorOf(graph(), 'step', 'uid-vistoria')!;
    expect(stepAnchor).toEqual({ kind: 'step', key: 'vistoria' });
    expect(uidByAnchor(reloaded(), stepAnchor)).toBe('novo-uid-vistoria');

    const transitionAnchor = anchorOf(graph(), 'transition', 'uid-vistoria-voltar')!;
    expect(transitionAnchor).toMatchObject({ kind: 'transition', fromStepKey: 'vistoria' });
    expect(uidByAnchor(reloaded(), transitionAnchor)).toBe('novo-uid-vistoria-voltar');
  });

  it('sem item ou com chave repetida, não reencontra nada', () => {
    expect(anchorOf(graph(), 'step', 'nao-existe')).toBeNull();
    expect(uidByAnchor(graph(), { kind: 'step', key: 'nao_existe' })).toBeNull();
    const g = graph();
    const twice: Graph = { ...g, steps: [...g.steps, { ...g.steps[1]!, uid: 'outra' }] };
    expect(uidByAnchor(twice, { kind: 'step', key: 'vistoria' })).toBeNull();
  });
});

describe('removeStep', () => {
  it('tira a etapa e as transições ligadas a ela, sem mudar o grafo recebido', () => {
    const before = graph();
    const after = removeStep(before, 'uid-triagem');

    expect(after.steps.map((s) => s.key)).toEqual(['vistoria', 'concluida']);
    expect(after.transitions.map((t) => t.key)).toEqual(['concluir']);
    expect(before.steps).toHaveLength(3);
    expect(removeStep(before, 'nao-existe')).toBe(before);
  });
});

describe('removeTransition', () => {
  it('tira só a transição', () => {
    const after = removeTransition(graph(), 'uid-vistoria-voltar');

    expect(after.transitions.map((t) => t.key)).toEqual(['vistoriar', 'concluir']);
    expect(after.steps).toHaveLength(3);
  });
});
