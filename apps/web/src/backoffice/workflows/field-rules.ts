import type {
  TransitionRequirements,
  WorkflowStepInput,
  WorkflowTransitionInput,
  WorkflowTransitionTrigger,
} from '@alocidadao/shared';
import type { FormItem } from './editor-form';

export type StepFieldsPatch = Partial<Omit<WorkflowStepInput, 'key' | 'name'>>;
export type TransitionFieldsPatch = Partial<Omit<WorkflowTransitionInput, 'key'>>;

/** Aplica a mudança na etapa com as regras do tipo (cidadão e final não têm posto; final não tem prazo). */
export function withStepTypeRules(
  step: FormItem<WorkflowStepInput>,
  patch: StepFieldsPatch,
): FormItem<WorkflowStepInput> {
  const next = { ...step, ...patch };
  if (next.stepType === 'citizen' || next.stepType === 'final') {
    next.departmentId = null;
    next.useCategoryDepartment = false;
  }
  if (next.stepType === 'final') {
    next.slaDays = null;
    if (!['completed', 'rejected', 'cancelled'].includes(next.publicStatus)) {
      next.publicStatus = 'completed';
    }
  }
  return next;
}

/** Ao trocar o gatilho, ajusta quem pode executar e os dias da ação automática. */
export function withTriggerRules(
  transition: FormItem<WorkflowTransitionInput>,
  trigger: WorkflowTransitionTrigger | undefined,
): FormItem<WorkflowTransitionInput> {
  if (!trigger) return transition;
  if (trigger === 'auto_timeout') {
    return {
      ...transition,
      allowedActors: ['system'],
      autoAfterDays: transition.autoAfterDays ?? 7,
    };
  }
  const next = { ...transition, autoAfterDays: null };
  if (trigger === 'field_complete' || trigger === 'field_impediment') {
    next.allowedActors = ['field_agent'];
  } else if (trigger === 'citizen_confirm' || trigger === 'citizen_contest') {
    next.allowedActors = ['citizen'];
  }
  return next;
}

export const REQUIREMENT_LABELS: { key: keyof TransitionRequirements; label: string }[] = [
  { key: 'comment', label: 'Comentário' },
  { key: 'reason', label: 'Motivo' },
  { key: 'photo', label: 'Foto' },
  { key: 'team', label: 'Equipe' },
  { key: 'dueDate', label: 'Prazo' },
];
