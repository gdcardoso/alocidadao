import { describe, expect, it } from 'vitest';
import { computeWorkflowLayout, type DiagramStepNode, type DiagramTransitionEdge } from './layout';

const step = (key: string, overrides: Partial<DiagramStepNode> = {}): DiagramStepNode => ({
  id: key,
  uid: key,
  key,
  name: key,
  stepType: 'review',
  stationLabel: 'Obras',
  publicStatus: 'in_progress',
  slaDays: 2,
  isInitial: false,
  visibleToCitizen: false,
  ...overrides,
});

describe('computeWorkflowLayout', () => {
  it('places steps left-to-right from the initial step even with loops', () => {
    const steps = [
      step('triagem', { isInitial: true }),
      step('obras'),
      step('campo', { stepType: 'field' }),
      step('concluida', { stepType: 'final', stationLabel: null, slaDays: null }),
    ];
    const transitions: DiagramTransitionEdge[] = [
      {
        id: 't1',
        uid: 't1',
        key: 'a',
        label: 'A',
        fromStepKey: 'triagem',
        toStepKey: 'obras',
        trigger: 'manual',
        autoAfterDays: null,
      },
      {
        id: 't2',
        uid: 't2',
        key: 'b',
        label: 'B',
        fromStepKey: 'obras',
        toStepKey: 'campo',
        trigger: 'manual',
        autoAfterDays: null,
      },
      {
        id: 't3',
        uid: 't3',
        key: 'c',
        label: 'Retrabalho',
        fromStepKey: 'campo',
        toStepKey: 'obras',
        trigger: 'manual',
        autoAfterDays: null,
      },
      {
        id: 't4',
        uid: 't4',
        key: 'd',
        label: 'Concluir',
        fromStepKey: 'campo',
        toStepKey: 'concluida',
        trigger: 'field_complete',
        autoAfterDays: null,
      },
    ];

    const pos = computeWorkflowLayout(steps, transitions);
    expect(pos.get('triagem')!.x).toBe(0);
    expect(pos.get('obras')!.x).toBeGreaterThan(pos.get('triagem')!.x);
    expect(pos.get('campo')!.x).toBeGreaterThan(pos.get('obras')!.x);
    expect(pos.get('concluida')!.x).toBeGreaterThan(pos.get('campo')!.x);
  });

  it('preserves explicit distinct positions when all steps define them', () => {
    const steps = [
      step('a', { isInitial: true, position: { x: 10, y: 20 } }),
      step('b', { position: { x: 400, y: 80 } }),
    ];
    const pos = computeWorkflowLayout(steps, []);
    expect(pos.get('a')).toEqual({ x: 10, y: 20 });
    expect(pos.get('b')).toEqual({ x: 400, y: 80 });
  });

  it('indexa as posições pelo uid, não pela chave', () => {
    const steps = [step('triagem', { uid: 'u1', isInitial: true }), step('obras', { uid: 'u2' })];
    const pos = computeWorkflowLayout(steps, [
      {
        id: 't1',
        uid: 't1',
        key: 'a',
        label: 'A',
        fromStepKey: 'triagem',
        toStepKey: 'obras',
        trigger: 'manual',
        autoAfterDays: null,
      },
    ]);

    expect([...pos.keys()]).toEqual(['u1', 'u2']);
    expect(pos.get('u2')!.x).toBeGreaterThan(pos.get('u1')!.x);
  });
});
