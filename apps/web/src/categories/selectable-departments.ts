import type { DepartmentRow } from '@alocidadao/shared';

/** Recusa do painel quando a secretaria escolhida foi desligada (ou some) no meio do caminho. */
export const DEPARTMENT_UNAVAILABLE_MESSAGE =
  'Uma secretaria escolhida não está mais ligada nesta prefeitura. Escolha outra.';

/**
 * Secretarias que a prefeitura pode escolher (RF-13): só as ligadas. As de `keep` (o vínculo que o
 * item já tem) continuam na lista mesmo desligadas, marcadas, para a edição não trocar sozinha.
 */
export function selectableDepartments(
  items: readonly DepartmentRow[] | undefined,
  keep: readonly string[] = [],
): { id: string; name: string }[] {
  return (items ?? [])
    .filter((department) => department.active || keep.includes(department.id))
    .map((department) => ({
      id: department.id,
      name: department.active ? department.name : `${department.name} (desligada)`,
    }));
}
