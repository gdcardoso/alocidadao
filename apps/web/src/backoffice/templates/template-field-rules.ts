import type {
  WorkflowTemplateStep,
  WorkflowTransitionInput,
  WorkflowTransitionTrigger,
} from '@alocidadao/shared';
import type { FormItem } from '../workflows/editor-form';

export type TemplateStepPatch = Partial<Omit<WorkflowTemplateStep, 'key' | 'name'>>;
export type TemplateTransitionPatch = Partial<Omit<WorkflowTransitionInput, 'key'>>;

/** Regras do tipo de etapa: cidadão e final não têm papel de posto; final não tem prazo. */
export function withTemplateStepRules(
  step: FormItem<WorkflowTemplateStep>,
  patch: TemplateStepPatch,
): FormItem<WorkflowTemplateStep> {
  const next = { ...step, ...patch };
  if (next.stepType === 'citizen' || next.stepType === 'final') next.stationRole = null;
  if (next.stepType === 'final') {
    next.slaDays = null;
    if (!['completed', 'rejected', 'cancelled'].includes(next.publicStatus)) {
      next.publicStatus = 'completed';
    }
  }
  return next;
}

/** Ao trocar o gatilho: automático só pelo sistema, com prazo; os outros não têm prazo. */
export function withTemplateTriggerRules(
  transition: FormItem<WorkflowTransitionInput>,
  trigger: WorkflowTransitionTrigger | undefined,
): FormItem<WorkflowTransitionInput> {
  if (trigger === 'auto_timeout') {
    return {
      ...transition,
      allowedActors: ['system'],
      autoAfterDays: transition.autoAfterDays ?? 7,
    };
  }
  return trigger ? { ...transition, autoAfterDays: null } : transition;
}
