import type { WorkflowValidationIssue } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  generalProblem,
  problemUids,
  problemsOf,
  targetAt,
  targetForIssue,
  uniqueProblems,
} from './problems';

const graph = {
  steps: [
    { uid: 's1', key: 'triagem' },
    { uid: 's2', key: 'vistoria' },
  ],
  transitions: [
    { uid: 't1', key: 'concluir', fromStepKey: 'triagem' },
    { uid: 't2', key: 'concluir', fromStepKey: 'vistoria' },
    { uid: 't3', key: 'voltar', fromStepKey: 'vistoria' },
  ],
};

const issue = (extra: Partial<WorkflowValidationIssue>): WorkflowValidationIssue => ({
  code: 'auto_timeout_requires_days',
  message: 'x',
  ...extra,
});

describe('targetAt', () => {
  it('aponta o item pela posição, com o campo quando houver', () => {
    expect(targetAt(graph, { kind: 'step', index: 1 })).toEqual({ kind: 'step', uid: 's2' });
    expect(targetAt(graph, { kind: 'transition', index: 0, field: 'label' })).toEqual({
      kind: 'transition',
      uid: 't1',
      field: 'label',
    });
  });

  it('posição ausente ou fora da lista fica sem alvo', () => {
    expect(targetAt(graph, { kind: 'step', index: undefined })).toBeNull();
    expect(targetAt(graph, { kind: 'transition', index: 9 })).toBeNull();
  });
});

describe('targetForIssue (Validar e publicar, pela chave)', () => {
  it('etapa pela chave', () => {
    expect(targetForIssue(graph, issue({ stepKey: 'vistoria' }))).toEqual({
      kind: 'step',
      uid: 's2',
    });
  });

  it('transição pela chave e pela etapa de origem', () => {
    expect(
      targetForIssue(graph, issue({ stepKey: 'vistoria', transitionKey: 'concluir' })),
    ).toEqual({ kind: 'transition', uid: 't2' });
  });

  it('transição sem origem só casa quando a chave é única', () => {
    expect(targetForIssue(graph, issue({ transitionKey: 'voltar' }))).toEqual({
      kind: 'transition',
      uid: 't3',
    });
    expect(targetForIssue(graph, issue({ transitionKey: 'concluir' }))).toBeNull();
  });

  it('chave que não existe mais, ou problema sem chave, fica sem alvo', () => {
    expect(targetForIssue(graph, issue({ stepKey: 'antiga' }))).toBeNull();
    expect(targetForIssue(graph, issue({}))).toBeNull();
  });
});

describe('uniqueProblems, problemUids e problemsOf', () => {
  const problems = [
    { message: 'A', target: { kind: 'step' as const, uid: 's1' } },
    { message: 'A', target: { kind: 'step' as const, uid: 's2' } },
    { message: 'B', target: { kind: 'transition' as const, uid: 't1', field: 'label' } },
    generalProblem('C'),
  ];

  it('a frase repetida fica uma vez, com o primeiro alvo', () => {
    expect(uniqueProblems(problems).map((p) => [p.message, p.target?.uid ?? null])).toEqual([
      ['A', 's1'],
      ['B', 't1'],
      ['C', null],
    ]);
  });

  it('lista os itens com problema e os problemas de um item', () => {
    expect([...problemUids(problems)].toSorted()).toEqual(['s1', 's2', 't1']);
    expect(problemsOf(problems, 't1').map((p) => p.message)).toEqual(['B']);
    expect(problemsOf(problems, 'nada')).toEqual([]);
  });
});
