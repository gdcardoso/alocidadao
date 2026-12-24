import { useId } from 'react';
import type { FieldContext } from '../../workflow/builder/FlowBuilder';

/**
 * Problema de cada campo do painel: a frase, o id do texto sob o campo e os atributos que ligam
 * o campo a ele (`aria-invalid` e `aria-describedby`).
 */
export function useFieldProblems(context: FieldContext) {
  const id = useId();
  return {
    id,
    problem: (field: string) => {
      const message = context.problemFor(field);
      const problemId = `${id}-${field}-problem`;
      return {
        message,
        problemId,
        inputProps: message ? { 'aria-invalid': true as const, 'aria-describedby': problemId } : {},
      };
    },
  };
}
