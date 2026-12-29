import {
  DEADLINE_DAYS_MAX,
  TENANT_ACTIVITY_BATCH_MAX,
  type AvailableActivity,
  type TenantActivityReleaseItem,
} from '@alocidadao/shared';

export const DEFAULT_DEADLINE_DAYS = 7;

/** Secretaria, prazo e workflow de uma liberação; o prazo fica em texto enquanto se digita. */
export interface ReleaseValues {
  departmentId: string;
  deadline: string;
  /** `''` segue o workflow padrão da prefeitura. */
  workflowId: string;
}

export interface ReleaseState {
  /** Ids das atividades marcadas, na ordem da lista. */
  selected: string[];
  /** Valores iguais para todas (o caso comum) ou linha a linha. */
  same: boolean;
  shared: ReleaseValues;
  perRow: Record<string, ReleaseValues>;
}

export function initialReleaseState(departments: readonly { id: string }[]): ReleaseState {
  return {
    selected: [],
    same: true,
    shared: {
      // Com uma secretaria só, ela já vem escolhida.
      departmentId: departments.length === 1 ? departments[0]!.id : '',
      deadline: String(DEFAULT_DEADLINE_DAYS),
      workflowId: '',
    },
    perRow: {},
  };
}

/** Pode marcar: não está bloqueada e o lote não passou do máximo da API. */
export function canSelect(state: ReleaseState, activity: AvailableActivity): boolean {
  if (activity.blockedReason !== null) return false;
  return (
    state.selected.includes(activity.activityId) ||
    state.selected.length < TENANT_ACTIVITY_BATCH_MAX
  );
}

export function toggleSelected(
  state: ReleaseState,
  activity: AvailableActivity,
  on: boolean,
): ReleaseState {
  if (on && !canSelect(state, activity)) return state;
  const selected = on
    ? [...new Set([...state.selected, activity.activityId])]
    : state.selected.filter((id) => id !== activity.activityId);
  return { ...state, selected };
}

/** Marca (ou desmarca) todas as visíveis que podem ser marcadas, até o máximo do lote. */
export function toggleAll(
  state: ReleaseState,
  visible: readonly AvailableActivity[],
  on: boolean,
): ReleaseState {
  const ids = visible
    .filter((activity) => activity.blockedReason === null)
    .map((a) => a.activityId);
  if (!on) return { ...state, selected: state.selected.filter((id) => !ids.includes(id)) };
  const selected = [...state.selected];
  for (const id of ids) {
    if (selected.length >= TENANT_ACTIVITY_BATCH_MAX) break;
    if (!selected.includes(id)) selected.push(id);
  }
  return { ...state, selected };
}

/** Os valores de uma linha: os iguais para todas, ou os da própria linha (que começam iguais). */
export function rowValues(state: ReleaseState, activityId: string): ReleaseValues {
  return state.same ? state.shared : (state.perRow[activityId] ?? state.shared);
}

/** Passa a ajustar linha a linha: cada linha começa com os valores comuns. */
export function withSame(state: ReleaseState, same: boolean): ReleaseState {
  if (same || !state.same) return { ...state, same };
  const perRow = Object.fromEntries(
    state.selected.map((id) => [id, state.perRow[id] ?? state.shared]),
  );
  return { ...state, same, perRow };
}

export function setRowValue(
  state: ReleaseState,
  activityId: string | null,
  patch: Partial<ReleaseValues>,
): ReleaseState {
  if (activityId === null) return { ...state, shared: { ...state.shared, ...patch } };
  return {
    ...state,
    perRow: { ...state.perRow, [activityId]: { ...rowValues(state, activityId), ...patch } },
  };
}

export function parseDeadline(raw: string): number | null {
  const value = Number(raw.trim());
  return raw.trim() !== '' && Number.isInteger(value) && value >= 1 && value <= DEADLINE_DAYS_MAX
    ? value
    : null;
}

/** O que falta para liberar, em português. */
export function releaseIssues(state: ReleaseState): string[] {
  if (state.selected.length === 0) return ['Marque ao menos uma atividade.'];
  const rows = state.same ? [state.shared] : state.selected.map((id) => rowValues(state, id));
  const issues: string[] = [];
  if (rows.some((values) => values.departmentId === '')) issues.push('Escolha a secretaria.');
  if (rows.some((values) => parseDeadline(values.deadline) === null)) {
    issues.push(`O prazo vai de 1 a ${DEADLINE_DAYS_MAX} dias.`);
  }
  return issues;
}

/** O corpo do POST, na ordem marcada. */
export function releaseItems(state: ReleaseState): TenantActivityReleaseItem[] {
  return state.selected.map((activityId) => {
    const values = rowValues(state, activityId);
    return {
      activityId,
      departmentId: values.departmentId,
      deadlineDays: parseDeadline(values.deadline) ?? DEFAULT_DEADLINE_DAYS,
      workflowId: values.workflowId === '' ? null : values.workflowId,
    };
  });
}
