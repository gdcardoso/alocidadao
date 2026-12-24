import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { stubReactFlowLayout } from '../test/react-flow';
import type { DiagramStepNode, DiagramTransitionEdge } from './layout';
import { WorkflowDiagram } from './WorkflowDiagram';

stubReactFlowLayout();

const step = (key: string, extra: Partial<DiagramStepNode> = {}): DiagramStepNode => ({
  id: key,
  uid: `uid-${key}`,
  key,
  name: key[0]!.toUpperCase() + key.slice(1),
  stepType: 'review',
  stationLabel: 'Obras',
  publicStatus: 'in_progress',
  slaDays: 2,
  isInitial: false,
  visibleToCitizen: false,
  ...extra,
});

const STEPS = [
  step('triagem', { isInitial: true }),
  step('vistoria', { stepType: 'field' }),
  step('concluida', { name: 'Concluída', stepType: 'final', stationLabel: null, slaDays: null }),
];

const TRANSITIONS: DiagramTransitionEdge[] = [
  {
    id: 'uid-t1',
    uid: 'uid-t1',
    key: 'vistoriar',
    label: 'Vistoriar',
    fromStepKey: 'triagem',
    toStepKey: 'vistoria',
    trigger: 'manual',
    autoAfterDays: null,
  },
  {
    id: 'uid-t2',
    uid: 'uid-t2',
    key: 'concluir',
    label: 'Concluir',
    fromStepKey: 'vistoria',
    toStepKey: 'concluida',
    trigger: 'manual',
    autoAfterDays: null,
  },
  {
    id: 'uid-t3',
    uid: 'uid-t3',
    key: 'orfa',
    label: 'Órfã',
    fromStepKey: 'vistoria',
    toStepKey: 'nao_existe',
    trigger: 'manual',
    autoAfterDays: null,
  },
];

/** Monta no modo de edição e espera o React Flow medir e mostrar as caixas. */
async function renderEditable(extra: Partial<Parameters<typeof WorkflowDiagram>[0]> = {}) {
  const handlers = { onOpenStep: vi.fn(), onOpenTransition: vi.fn(), onAddStep: vi.fn() };
  render(
    <WorkflowDiagram steps={STEPS} transitions={TRANSITIONS} editable {...handlers} {...extra} />,
  );
  await screen.findAllByRole('button', { name: /^Etapa / });
  return handlers;
}

describe('WorkflowDiagram no modo de edição', () => {
  it('cada caixa é um botão com nome acessível e abre a etapa pelo uid', async () => {
    const { onOpenStep } = await renderEditable();

    const triagem = screen.getByRole('button', {
      name: 'Etapa Triagem, tipo Análise, secretaria Obras, prazo 2 dias, Início',
    });
    fireEvent.click(triagem);
    expect(onOpenStep).toHaveBeenCalledWith('uid-triagem');
    expect(screen.getByRole('button', { name: 'Etapa Concluída, tipo Final' })).toBeInTheDocument();
  });

  it('o rótulo da seta é um botão que abre a transição', async () => {
    const { onOpenTransition } = await renderEditable();

    fireEvent.click(
      screen.getByRole('button', { name: 'Transição Concluir, de Vistoria para Concluída' }),
    );
    expect(onOpenTransition).toHaveBeenCalledWith('uid-t2');
  });

  it('não desenha a seta para etapa que não existe mais', async () => {
    await renderEditable();

    expect(screen.queryByRole('button', { name: /Transição Órfã/ })).not.toBeInTheDocument();
  });

  it('"Adicionar etapa" chama onAddStep', async () => {
    const { onAddStep } = await renderEditable();

    fireEvent.click(screen.getByRole('button', { name: 'Adicionar etapa' }));
    expect(onAddStep).toHaveBeenCalledTimes(1);
  });

  it('marca o item aberto e os itens com problema', async () => {
    await renderEditable({
      selected: { kind: 'step', uid: 'uid-vistoria' },
      problemUids: new Set(['uid-triagem', 'uid-t1']),
    });

    expect(screen.getByRole('button', { name: /^Etapa Vistoria/ })).toHaveAttribute(
      'aria-current',
      'true',
    );
    const withProblem = screen.getByRole('button', { name: /^Etapa Triagem.*, Corrigir$/ });
    expect(within(withProblem).getByText('Corrigir')).toBeInTheDocument();
    expect(
      screen.getByRole('button', {
        name: 'Transição Vistoriar, de Triagem para Vistoria, Corrigir',
      }),
    ).toBeInTheDocument();
  });

  it('o id da caixa é o uid: trocar o nome não muda a caixa', async () => {
    const { onOpenStep } = await renderEditable({
      steps: [
        step('triagem_nova', { uid: 'uid-triagem', name: 'Triagem nova' }),
        ...STEPS.slice(1),
      ],
      transitions: [],
    });

    fireEvent.click(screen.getByRole('button', { name: /^Etapa Triagem nova/ }));
    expect(onOpenStep).toHaveBeenCalledWith('uid-triagem');
  });

  it('as caixas não ficam também no Tab do React Flow (uma parada por item)', async () => {
    await renderEditable();

    const node = screen
      .getByRole('button', { name: /^Etapa Triagem/ })
      .closest('.react-flow__node');
    expect(node).not.toHaveAttribute('tabindex');
  });

  it('as setas também não entram no Tab do React Flow', async () => {
    await renderEditable();

    const edges = document.querySelectorAll('.react-flow__edge');
    expect(edges.length).toBe(2);
    for (const edge of edges) expect(edge).not.toHaveAttribute('tabindex');
  });

  it('"Adicionar etapa" vem antes do desenho na ordem do Tab', async () => {
    await renderEditable();

    const add = screen.getByRole('button', { name: 'Adicionar etapa' });
    const firstStep = screen.getAllByRole('button', { name: /^Etapa / })[0]!;
    expect(add.compareDocumentPosition(firstStep) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  it('no Tab, as etapas vêm antes dos rótulos de seta, e o zoom fica por último', async () => {
    await renderEditable();

    const names = screen
      .getAllByRole('button')
      .map((button) => button.getAttribute('aria-label') ?? button.textContent);
    expect(names).toEqual([
      'Adicionar etapa',
      'Etapa Triagem, tipo Análise, secretaria Obras, prazo 2 dias, Início',
      'Etapa Vistoria, tipo Campo, secretaria Obras, prazo 2 dias',
      'Etapa Concluída, tipo Final',
      'Transição Vistoriar, de Triagem para Vistoria',
      'Transição Concluir, de Vistoria para Concluída',
      'Aproximar',
      'Afastar',
      'Ajustar à tela',
    ]);
  });

  it('o botão da caixa só tem conteúdo de frase (nenhum div dentro de button)', async () => {
    await renderEditable({ problemUids: new Set(['uid-triagem']) });

    for (const button of document.querySelectorAll('.react-flow__node button')) {
      expect(button.querySelector('div, p, section')).toBeNull();
    }
  });

  it('BUG-01: na edição a caixa recebe o clique do mouse (o React Flow tiraria os eventos dela)', async () => {
    await renderEditable();

    for (const node of document.querySelectorAll<HTMLElement>('.react-flow__node')) {
      expect(node.style.pointerEvents).toBe('all');
    }
  });

  it('BUG-02: setas entre as mesmas etapas não põem um rótulo em cima do outro', async () => {
    const parallel = (uid: string, label: string): DiagramTransitionEdge => ({
      ...TRANSITIONS[0]!,
      id: uid,
      uid,
      key: uid,
      label,
    });
    await renderEditable({
      transitions: [parallel('t1', 'Vistoriar'), parallel('t2', 'Pedir ajuste')],
    });

    const transforms = ['Vistoriar', 'Pedir ajuste'].map(
      (label) =>
        screen.getByRole('button', { name: `Transição ${label}, de Triagem para Vistoria` }).style
          .transform,
    );
    expect(transforms[0]).not.toBe(transforms[1]);
  });

  it('BUG-05: o prazo não se repete quando o rótulo já o diz', async () => {
    const auto: DiagramTransitionEdge = {
      ...TRANSITIONS[1]!,
      label: 'Confirmação automática (7 dias)',
      trigger: 'auto_timeout',
      autoAfterDays: 7,
    };
    await renderEditable({ transitions: [auto] });

    expect(
      screen.getByRole('button', {
        name: 'Transição Confirmação automática (7 dias), de Vistoria para Concluída',
      }),
    ).toHaveTextContent(/^Confirmação automática \(7 dias\)$/);
  });

  it('sem onOpenTransition, o rótulo da seta não vira botão', async () => {
    await renderEditable({ onOpenTransition: undefined });

    expect(screen.queryByRole('button', { name: /^Transição / })).not.toBeInTheDocument();
    expect(screen.getByText('Concluir')).toBeInTheDocument();
  });

  it('ao remontar os nós (outro item aberto), as caixas continuam visíveis e focáveis', async () => {
    const handlers = { onOpenStep: vi.fn(), onOpenTransition: vi.fn() };
    const { rerender } = render(
      <WorkflowDiagram steps={STEPS} transitions={TRANSITIONS} editable {...handlers} />,
    );
    await screen.findAllByRole('button', { name: /^Etapa / });

    rerender(
      <WorkflowDiagram
        steps={STEPS}
        transitions={TRANSITIONS}
        editable
        selected={{ kind: 'step', uid: 'uid-vistoria' }}
        {...handlers}
      />,
    );

    // Sem a medida guardada, o React Flow esconderia as caixas até medi-las de novo.
    for (const node of document.querySelectorAll('.react-flow__node')) {
      expect(node).not.toHaveStyle({ visibility: 'hidden' });
    }
  });
});

describe('WorkflowDiagram no modo de leitura', () => {
  it('não tem botões nas caixas nem nas setas, e a seleção é pela chave', async () => {
    const onSelectStep = vi.fn();
    const { container } = render(
      <WorkflowDiagram
        steps={STEPS}
        transitions={TRANSITIONS}
        selectedStepKey="vistoria"
        onSelectStep={onSelectStep}
      />,
    );
    await screen.findAllByText('Obras');

    expect(screen.queryByRole('button', { name: /^Etapa / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Transição / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Adicionar etapa' })).not.toBeInTheDocument();
    const node = container
      .querySelector('[data-step-key="triagem"]')!
      .closest('.react-flow__node')!;
    fireEvent.click(node);
    expect(onSelectStep).toHaveBeenCalledWith('triagem');
  });

  it('mostra a legenda de progresso com etapa atual e destaca a escolhida', async () => {
    const { container } = render(
      <WorkflowDiagram
        steps={STEPS}
        transitions={TRANSITIONS}
        currentStepId="vistoria"
        visitedStepIds={['triagem']}
        selectedStepKey="concluida"
        onSelectStep={vi.fn()}
      />,
    );
    await screen.findAllByText('Obras');

    expect(screen.getByText('Etapa atual')).toBeInTheDocument();
    expect(screen.getByText('Já percorrida')).toBeInTheDocument();
    const selected = container.querySelector('[data-step-key="concluida"]')!;
    expect(selected.className).toMatch(/nodeSelected/);
  });

  /** Nenhum texto, nome, título ou papel em inglês vindo do React Flow. */
  function expectNoEnglish() {
    const english =
      /zoom|fit view|control panel|press enter|select a node|select an edge|edge from|^node$|^edge$/i;
    expect(document.body.textContent).not.toMatch(english);
    for (const element of document.querySelectorAll('*')) {
      for (const attribute of ['aria-label', 'title', 'aria-roledescription']) {
        expect(element.getAttribute(attribute) ?? '').not.toMatch(english);
      }
    }
  }

  it('modo de leitura: nada em inglês, e setas e caixas têm nome e papel em português', async () => {
    render(<WorkflowDiagram steps={STEPS} transitions={TRANSITIONS} onSelectStep={vi.fn()} />);
    await screen.findAllByText('Triagem');

    expect(screen.getByRole('button', { name: 'Aproximar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Afastar' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Ajustar à tela' })).toBeInTheDocument();
    expect(document.querySelector('.react-flow__controls')).toHaveAttribute(
      'aria-label',
      'Controles do diagrama',
    );
    const edge = document.querySelector('.react-flow__edge')!;
    expect(edge).toHaveAttribute('aria-label', 'Transição Vistoriar, de Triagem para Vistoria');
    expect(edge).toHaveAttribute('aria-roledescription', 'transição');
    expect(document.querySelector('.react-flow__node')).toHaveAttribute(
      'aria-roledescription',
      'etapa',
    );
    expectNoEnglish();
  });

  it('modo de edição: as setas ficam fora da árvore de acessibilidade, e nada sai em inglês', async () => {
    await renderEditable();

    for (const edge of document.querySelectorAll('.react-flow__edge')) {
      expect(edge).toHaveAttribute('aria-hidden', 'true');
      expect(edge).not.toHaveAttribute('aria-roledescription');
    }
    for (const node of document.querySelectorAll('.react-flow__node')) {
      expect(node).not.toHaveAttribute('aria-roledescription');
    }
    expectNoEnglish();
  });

  it('a automática mostra o prazo por extenso no rótulo e no nome, sem animação', async () => {
    const auto: DiagramTransitionEdge = {
      ...TRANSITIONS[1]!,
      label: 'Encerrar',
      trigger: 'auto_timeout',
      autoAfterDays: 7,
    };
    await renderEditable({ transitions: [auto] });

    const button = screen.getByRole('button', {
      name: 'Transição Encerrar (7 dias), de Vistoria para Concluída',
    });
    expect(button).toHaveTextContent('Encerrar (7 dias)');
    expect(document.querySelector('.react-flow__edge')).not.toHaveClass('animated');
  });
});
