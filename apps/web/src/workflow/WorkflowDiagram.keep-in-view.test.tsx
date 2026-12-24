import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { stubReactFlowLayout } from '../test/react-flow';
import type { DiagramStepNode, DiagramTransitionEdge } from './layout';
import { WorkflowDiagram } from './WorkflowDiagram';

stubReactFlowLayout();

/** O que o diagrama pede para manter à vista. */
const kept = vi.fn();
vi.mock('./keep-in-view', () => ({
  KeepInView: (props: { selectedUid: string | null }) => {
    kept(props.selectedUid);
    return null;
  },
}));

const step = (key: string): DiagramStepNode => ({
  id: key,
  uid: `uid-${key}`,
  key,
  name: key,
  stepType: 'review',
  stationLabel: null,
  publicStatus: 'open',
  slaDays: 1,
  isInitial: key === 'a',
  visibleToCitizen: false,
});
const STEPS = [step('a'), step('b')];
const TRANSITIONS: DiagramTransitionEdge[] = [
  {
    id: 'uid-t',
    uid: 'uid-t',
    key: 't',
    label: 'T',
    fromStepKey: 'a',
    toStepKey: 'b',
    trigger: 'manual',
    autoAfterDays: null,
  },
];

describe('WorkflowDiagram e o KeepInView', () => {
  it.each([
    ['etapa', { kind: 'step' as const, uid: 'uid-b' }],
    ['transição (BUG-07)', { kind: 'transition' as const, uid: 'uid-t' }],
  ])('mantém à vista o item aberto: %s', async (_kind, selected) => {
    render(
      <WorkflowDiagram
        steps={STEPS}
        transitions={TRANSITIONS}
        editable
        selected={selected}
        onOpenStep={vi.fn()}
        onOpenTransition={vi.fn()}
      />,
    );
    await screen.findAllByRole('button', { name: /^Etapa / });

    expect(kept).toHaveBeenLastCalledWith(selected.uid);
  });
});
