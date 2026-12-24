import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type WorkflowTemplateStep,
  type WorkflowTransitionInput,
} from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import type { FormItem } from '../workflows/editor-form';
import { withTemplateStepRules, withTemplateTriggerRules } from './template-field-rules';

const step: FormItem<WorkflowTemplateStep> = {
  uid: 's1',
  keyLocked: true,
  key: 'vistoria',
  name: 'Vistoria',
  stepType: 'field',
  stationRole: 'Obras',
  publicStatus: 'in_progress',
  slaDays: 5,
  isInitial: false,
  visibleToCitizen: false,
  position: null,
  sortOrder: 0,
};

const transition: FormItem<WorkflowTransitionInput> = {
  uid: 't1',
  keyLocked: true,
  key: 'concluir',
  label: 'Concluir',
  fromStepKey: 'vistoria',
  toStepKey: 'concluida',
  trigger: 'manual',
  allowedActors: ['manager'],
  requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
  visibleToCitizen: false,
  autoAfterDays: null,
  sortOrder: 0,
};

describe('withTemplateStepRules', () => {
  it('etapa final não tem papel nem prazo, e o status passa a ser de encerramento', () => {
    expect(withTemplateStepRules(step, { stepType: 'final' })).toMatchObject({
      stationRole: null,
      slaDays: null,
      publicStatus: 'completed',
    });
  });

  it('etapa final mantém um status de encerramento já escolhido', () => {
    const rejected = withTemplateStepRules(
      { ...step, publicStatus: 'rejected' },
      { stepType: 'final' },
    );
    expect(rejected.publicStatus).toBe('rejected');
  });

  it('etapa do cidadão perde o papel e mantém o prazo', () => {
    expect(withTemplateStepRules(step, { stepType: 'citizen' })).toMatchObject({
      stationRole: null,
      slaDays: 5,
    });
  });

  it('outros campos passam sem mexer no tipo', () => {
    expect(withTemplateStepRules(step, { slaDays: 9 })).toEqual({ ...step, slaDays: 9 });
  });
});

describe('withTemplateTriggerRules', () => {
  it('automático fica só com o sistema e ganha prazo de 7 dias', () => {
    expect(
      withTemplateTriggerRules({ ...transition, trigger: 'auto_timeout' }, 'auto_timeout'),
    ).toMatchObject({
      allowedActors: ['system'],
      autoAfterDays: 7,
    });
  });

  it('voltar para manual zera o prazo automático', () => {
    const auto = { ...transition, trigger: 'manual' as const, autoAfterDays: 7 };
    expect(withTemplateTriggerRules(auto, 'manual').autoAfterDays).toBeNull();
  });

  it('sem troca de gatilho, a transição passa igual', () => {
    const auto = { ...transition, autoAfterDays: 3 };
    expect(withTemplateTriggerRules(auto, undefined)).toBe(auto);
  });
});
