import { TENANT_ACTIVITY_BATCH_MAX, type AvailableActivity } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  initialReleaseState,
  releaseIssues,
  releaseItems,
  rowValues,
  setRowValue,
  toggleAll,
  toggleSelected,
  withSame,
} from './release-state';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const OBRAS = id(900);
const SAUDE = id(901);

function available(n: number, extra: Partial<AvailableActivity> = {}): AvailableActivity {
  return {
    activityId: id(n),
    name: `Atividade ${n}`,
    icon: 'construction',
    iconGroup: 'infrastructure',
    zones: ['urban'],
    groupId: null,
    groupName: null,
    mode: 'request',
    blockedReason: null,
    ...extra,
  };
}

describe('estado do diálogo de liberação', () => {
  it('com uma secretaria só, ela já vem escolhida; com várias, não', () => {
    expect(initialReleaseState([{ id: OBRAS }]).shared.departmentId).toBe(OBRAS);
    expect(initialReleaseState([{ id: OBRAS }, { id: SAUDE }]).shared.departmentId).toBe('');
  });

  it('bloqueada não se marca, nem pelo "marcar todas"', () => {
    const blocked = available(1, { blockedReason: 'department_missing' });
    let state = initialReleaseState([]);
    state = toggleSelected(state, blocked, true);
    expect(state.selected).toEqual([]);
    state = toggleAll(state, [blocked, available(2)], true);
    expect(state.selected).toEqual([id(2)]);
  });

  it('"marcar todas" para no máximo do lote', () => {
    const many = Array.from({ length: TENANT_ACTIVITY_BATCH_MAX + 5 }, (_, n) => available(n + 10));
    const state = toggleAll(initialReleaseState([]), many, true);
    expect(state.selected).toHaveLength(TENANT_ACTIVITY_BATCH_MAX);
    expect(toggleAll(state, many, false).selected).toEqual([]);
  });

  it('valores iguais para todas: 10 atividades, a mesma secretaria e o mesmo prazo', () => {
    let state = initialReleaseState([{ id: OBRAS }]);
    state = toggleAll(
      state,
      Array.from({ length: 10 }, (_, n) => available(n + 1)),
      true,
    );
    state = setRowValue(state, null, { deadline: '15' });
    expect(releaseIssues(state)).toEqual([]);
    const items = releaseItems(state);
    expect(items).toHaveLength(10);
    expect(new Set(items.map((item) => `${item.departmentId}/${item.deadlineDays}`))).toEqual(
      new Set([`${OBRAS}/15`]),
    );
    expect(items[0]!.workflowId).toBeNull();
  });

  it('linha a linha: cada linha começa com os valores comuns e muda sozinha', () => {
    let state = initialReleaseState([{ id: OBRAS }, { id: SAUDE }]);
    state = setRowValue(state, null, { departmentId: OBRAS });
    state = toggleSelected(state, available(1), true);
    state = toggleSelected(state, available(2), true);
    state = withSame(state, false);
    state = setRowValue(state, id(2), { departmentId: SAUDE, deadline: '30' });
    expect(rowValues(state, id(1))).toMatchObject({ departmentId: OBRAS, deadline: '7' });
    expect(releaseItems(state)).toEqual([
      { activityId: id(1), departmentId: OBRAS, deadlineDays: 7, workflowId: null },
      { activityId: id(2), departmentId: SAUDE, deadlineDays: 30, workflowId: null },
    ]);
    // Voltar a "iguais para todas" usa de novo os valores comuns.
    expect(releaseItems(withSame(state, true)).every((item) => item.departmentId === OBRAS)).toBe(
      true,
    );
  });

  it('diz o que falta: nada marcado, secretaria e prazo', () => {
    let state = initialReleaseState([{ id: OBRAS }, { id: SAUDE }]);
    expect(releaseIssues(state)).toEqual(['Marque ao menos uma atividade.']);
    state = toggleSelected(state, available(1), true);
    state = setRowValue(state, null, { deadline: '0' });
    expect(releaseIssues(state)).toEqual(['Escolha a secretaria.', 'O prazo vai de 1 a 365 dias.']);
  });
});
