import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createRef, useEffect, useState } from 'react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { keyboardFlowScript } from '../../test/flow-builder';
import { stubReactFlowLayout } from '../../test/react-flow';
import type { DiagramStepNode } from '../layout';
import {
  FlowBuilder,
  type BuilderStep,
  type BuilderTransition,
  type FlowBuilderHandle,
} from './FlowBuilder';
import { newStepItem, type FormGraph, type FormItem } from './form-graph';
import type { GraphProblem } from './problems';

stubReactFlowLayout();

type Step = BuilderStep & { stepType: DiagramStepNode['stepType'] };
type Transition = BuilderTransition;
type Graph = FormGraph<Step, Transition>;

const step = (uid: string, name: string, extra: Partial<Step> = {}): FormItem<Step> => ({
  uid,
  key: uid,
  name,
  keyLocked: true,
  isInitial: false,
  position: null,
  stepType: 'review',
  ...extra,
});

const transition = (
  uid: string,
  label: string,
  from: string,
  to: string,
): FormItem<Transition> => ({
  uid,
  key: uid,
  label,
  fromStepKey: from,
  toStepKey: to,
  trigger: 'manual',
  autoAfterDays: null,
  keyLocked: true,
});

const GRAPH: Graph = {
  steps: [
    step('triagem', 'Triagem', { isInitial: true }),
    step('vistoria', 'Vistoria', { stepType: 'field' }),
    step('concluida', 'Concluída', { stepType: 'final' }),
  ],
  transitions: [
    transition('vistoriar', 'Vistoriar', 'triagem', 'vistoria'),
    transition('concluir', 'Concluir', 'vistoria', 'concluida'),
    transition('encerrar', 'Encerrar', 'triagem', 'concluida'),
  ],
};

/** O grafo que a página guardaria, para conferir o que o montador mudou. */
const saved: { graph: Graph } = { graph: GRAPH };

function Harness({
  initial = GRAPH,
  editable = true,
  problems = [],
  openRef,
}: {
  initial?: Graph;
  editable?: boolean;
  problems?: GraphProblem[];
  openRef?: React.Ref<FlowBuilderHandle>;
}) {
  const [graph, setGraph] = useState(initial);
  useEffect(() => {
    saved.graph = graph;
  }, [graph]);
  return (
    <FlowBuilder<Step, Transition>
      graph={graph}
      onChange={(updater) => setGraph((prev) => updater(prev))}
      editable={editable}
      problems={problems}
      openRef={openRef}
      newStep={(g) =>
        newStepItem<Step>(g.steps, {
          name: 'Etapa nova',
          isInitial: false,
          position: null,
          stepType: 'review',
        })
      }
      newTransition={(_g, from, to) => ({
        ...transition(crypto.randomUUID(), '', from, to),
        key: `${from}_${to}`,
        keyLocked: false,
      })}
      toDiagramStep={(s) => ({
        id: s.uid,
        uid: s.uid,
        key: s.key,
        name: s.name,
        stepType: s.stepType,
        stationLabel: null,
        publicStatus: 'in_progress',
        slaDays: null,
        isInitial: s.isInitial,
        visibleToCitizen: false,
        position: s.position,
      })}
      renderStepFields={(s, index, context) => (
        <label>
          Nome da etapa
          <input
            value={s.name}
            disabled={!editable}
            aria-description={context.problemFor('name')}
            onChange={(event) =>
              setGraph((prev) => ({
                ...prev,
                steps: prev.steps.map((item, i) =>
                  i === index ? { ...item, name: event.target.value } : item,
                ),
              }))
            }
          />
        </label>
      )}
      renderTransitionFields={(t, index) => (
        <label>
          Rótulo do botão
          <input
            value={t.label}
            disabled={!editable}
            onChange={(event) =>
              setGraph((prev) => ({
                ...prev,
                transitions: prev.transitions.map((item, i) =>
                  i === index ? { ...item, label: event.target.value } : item,
                ),
              }))
            }
          />
        </label>
      )}
    />
  );
}

/** Monta e espera o React Flow medir e mostrar todas as caixas. */
async function renderBuilder(props: Parameters<typeof Harness>[0] = {}) {
  const steps = (props.initial ?? GRAPH).steps.length;
  render(<Harness {...props} />);
  await waitFor(() =>
    expect(
      screen.getAllByRole('button', { name: /^Etapa / }).filter((b) => b.closest('.react-flow')),
    ).toHaveLength(steps),
  );
}

const diagramStep = (name: RegExp) =>
  screen.getAllByRole('button', { name }).find((b) => b.closest('.react-flow'))!;
const indexRow = (name: string) =>
  screen
    .getAllByRole('button', { name: new RegExp(`^${name}`) })
    .find((b) => b.hasAttribute('data-index-uid'))!;
const panelByTitle = (title: string) => screen.getByRole('region', { name: title });

describe('FlowBuilder', () => {
  it('"+ Etapa" cria a etapa, abre o painel com o foco no nome e anuncia', async () => {
    await renderBuilder();

    fireEvent.click(screen.getAllByRole('button', { name: 'Adicionar etapa' })[0]!);

    const region = panelByTitle('Etapa nova');
    expect(within(region).getByLabelText('Nome da etapa')).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(/^Etapa nova criada\.$/);
    expect(saved.graph.steps).toHaveLength(4);
  });

  it('a caixa do diagrama abre o painel; Esc fecha e devolve o foco à caixa', async () => {
    await renderBuilder();

    fireEvent.click(diagramStep(/^Etapa Vistoria/));
    const region = panelByTitle('Vistoria');
    expect(within(region).getByRole('heading', { name: 'Vistoria' })).toHaveFocus();

    fireEvent.keyDown(within(region).getByLabelText('Nome da etapa'), { key: 'Escape' });
    expect(screen.queryByRole('region', { name: 'Vistoria' })).not.toBeInTheDocument();
    // A caixa continua visível (o React Flow não a esconde para medir de novo) e recebe o foco.
    expect(diagramStep(/^Etapa Vistoria/)).toHaveFocus();
  });

  it('a linha do índice abre o painel; Fechar devolve o foco à linha', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Concluir'));
    const region = panelByTitle('Concluir');
    expect(indexRow('Concluir')).toHaveAttribute('aria-current', 'true');

    fireEvent.click(within(region).getByRole('button', { name: 'Fechar' }));
    expect(indexRow('Concluir')).toHaveFocus();
  });

  it('editar o nome no painel atualiza a caixa e o índice', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Vistoria'));
    fireEvent.change(screen.getByLabelText('Nome da etapa'), {
      target: { value: 'Vistoria técnica' },
    });

    await waitFor(() => expect(diagramStep(/^Etapa Vistoria técnica/)).toBeInTheDocument());
    expect(indexRow('Vistoria técnica')).toBeInTheDocument();
    expect(panelByTitle('Vistoria técnica')).toBeInTheDocument();
  });

  it('Duplicar cria a cópia sem as saídas, abre o painel dela e anuncia', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Vistoria'));
    fireEvent.click(screen.getByRole('button', { name: 'Duplicar' }));

    const region = panelByTitle('Vistoria (cópia)');
    expect(
      within(region).getByText('Nenhuma saída: a etapa ainda não leva a outra.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Etapa Vistoria (cópia) criada.');
    expect(saved.graph.steps.map((s) => s.name)).toEqual([
      'Triagem',
      'Vistoria',
      'Vistoria (cópia)',
      'Concluída',
    ]);
    expect(saved.graph.transitions).toHaveLength(3);
  });

  it('Remover diz quantas transições saem junto e, ao confirmar, remove e anuncia', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Triagem'));
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    const dialog = screen.getByRole('dialog', { name: 'Remover a etapa Triagem?' });
    expect(dialog).toHaveTextContent('2 transições ligadas a ela também serão removidas.');

    fireEvent.click(within(dialog).getByRole('button', { name: 'Remover etapa' }));

    expect(saved.graph.steps.map((s) => s.uid)).toEqual(['vistoria', 'concluida']);
    expect(saved.graph.transitions.map((t) => t.uid)).toEqual(['concluir']);
    expect(screen.getByRole('status')).toHaveTextContent(
      'Etapa Triagem removida, com 2 transições.',
    );
    await waitFor(() =>
      expect(screen.getAllByRole('button', { name: 'Adicionar etapa' })[0]).toHaveFocus(),
    );
  });

  it('Cancelar na confirmação não remove nada', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Concluída'));
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar' }));

    expect(saved.graph.steps).toHaveLength(3);
    expect(panelByTitle('Concluída')).toBeInTheDocument();
  });

  it('a última etapa não tem Remover', async () => {
    await renderBuilder({
      initial: { steps: [step('unica', 'Única', { isInitial: true })], transitions: [] },
    });

    fireEvent.click(indexRow('Única'));

    expect(screen.getByRole('button', { name: 'Duplicar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument();
  });

  it('lista as saídas da etapa, e "+ Saída para…" cria e abre a transição', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Triagem'));
    const exits = screen.getByRole('group', { name: 'Saídas' });
    expect(
      within(exits)
        .getAllByRole('button')
        .map((b) => b.getAttribute('aria-label') ?? b.textContent),
    ).toEqual(['Vistoriar, para Vistoria', 'Encerrar, para Concluída', 'Saída para…']);

    fireEvent.click(within(exits).getByRole('button', { name: 'Saída para…' }));
    const select = within(exits).getByLabelText('Saída para');
    expect(
      within(select)
        .getAllByRole('option')
        .map((o) => o.textContent),
    ).toEqual(['Vistoria', 'Concluída']);
    fireEvent.change(select, { target: { value: 'concluida' } });
    fireEvent.click(within(exits).getByRole('button', { name: 'Criar saída' }));

    const created = saved.graph.transitions[3]!;
    expect(created).toMatchObject({ fromStepKey: 'triagem', toStepKey: 'concluida' });
    expect(screen.getByLabelText('Rótulo do botão')).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent('Saída para Concluída criada.');
  });

  it('a saída abre a transição, e "Voltar para <origem>" volta à etapa', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Vistoria'));
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Saídas' })).getByRole('button', {
        name: /^Concluir/,
      }),
    );
    expect(panelByTitle('Concluir')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Voltar para Vistoria' }));
    expect(panelByTitle('Vistoria')).toBeInTheDocument();
  });

  it('o rótulo da seta abre a transição; Remover confirma e tira a seta', async () => {
    await renderBuilder();

    fireEvent.click(
      screen.getByRole('button', { name: 'Transição Encerrar, de Triagem para Concluída' }),
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remover' }));
    fireEvent.click(screen.getByRole('button', { name: 'Remover transição' }));

    expect(saved.graph.transitions.map((t) => t.uid)).toEqual(['vistoriar', 'concluir']);
    expect(screen.getByRole('status')).toHaveTextContent('Transição Encerrar removida.');
    await waitFor(() => expect(diagramStep(/^Etapa Triagem/)).toHaveFocus());
  });

  it('só leitura: abre o painel com os campos travados e sem as ações de mudar', async () => {
    await renderBuilder({ editable: false });

    expect(screen.queryByRole('button', { name: 'Adicionar etapa' })).not.toBeInTheDocument();
    fireEvent.click(diagramStep(/^Etapa Triagem/));

    expect(screen.getByLabelText('Nome da etapa')).toBeDisabled();
    for (const name of ['Duplicar', 'Remover', 'Saída para…']) {
      expect(screen.queryByRole('button', { name })).not.toBeInTheDocument();
    }
    fireEvent.click(
      within(screen.getByRole('group', { name: 'Saídas' })).getByRole('button', {
        name: /^Vistoriar/,
      }),
    );
    expect(panelByTitle('Vistoriar')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Voltar para Triagem' })).toBeInTheDocument();
  });

  it('marca o problema no diagrama, no índice e no painel, junto do campo', async () => {
    const problems: GraphProblem[] = [
      {
        message: 'Etapa 2: informe o nome.',
        target: { kind: 'step', uid: 'vistoria', field: 'name' },
      },
      { message: 'O fluxo precisa de uma etapa final.', target: null },
    ];
    await renderBuilder({ problems });

    expect(diagramStep(/^Etapa Vistoria.*Corrigir$/)).toBeInTheDocument();
    expect(indexRow('Vistoria')).toHaveTextContent('Corrigir');
    fireEvent.click(indexRow('Vistoria'));

    const list = screen.getByRole('list', { name: 'Problemas deste item' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Etapa 2: informe o nome.']);
    expect(screen.getByLabelText('Nome da etapa')).toHaveAccessibleDescription(
      'Etapa 2: informe o nome.',
    );
  });

  it('openRef.open abre o item vindo de fora e põe o foco no painel', async () => {
    const ref = createRef<FlowBuilderHandle>();
    await renderBuilder({ openRef: ref });

    act(() => ref.current!.open({ kind: 'transition', uid: 'concluir' }));

    expect(screen.getByRole('heading', { name: 'Concluir' })).toHaveFocus();
  });

  it('a transição para etapa que não existe mais aparece no índice', async () => {
    await renderBuilder({
      initial: { ...GRAPH, transitions: [transition('orfa', 'Órfã', 'triagem', 'sumiu')] },
    });

    expect(indexRow('Órfã')).toHaveTextContent('de Triagem para etapa removida');
  });

  it('Cancelar e Esc no "+ Saída para…" fecham só o formulário e devolvem o foco ao botão', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Vistoria'));
    const exits = screen.getByRole('group', { name: 'Saídas' });
    fireEvent.click(within(exits).getByRole('button', { name: 'Saída para…' }));
    fireEvent.click(within(exits).getByRole('button', { name: 'Cancelar' }));
    expect(within(exits).getByRole('button', { name: 'Saída para…' })).toHaveFocus();

    fireEvent.click(within(exits).getByRole('button', { name: 'Saída para…' }));
    fireEvent.keyDown(within(exits).getByLabelText('Saída para'), { key: 'Escape' });
    expect(panelByTitle('Vistoria')).toBeInTheDocument();
    expect(within(exits).getByRole('button', { name: 'Saída para…' })).toHaveFocus();
  });

  it('abrir outra etapa não leva o formulário de saída aberto', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Vistoria'));
    fireEvent.click(screen.getByRole('button', { name: 'Saída para…' }));
    fireEvent.click(indexRow('Triagem'));

    expect(screen.queryByLabelText('Saída para')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Saída para…' })).toBeInTheDocument();
  });

  it('Esc com a confirmação aberta não fecha o painel; Cancelar volta o foco a Remover', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Concluída'));
    const remove = screen.getByRole('button', { name: 'Remover' });
    remove.focus();
    fireEvent.click(remove);
    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });

    expect(panelByTitle('Concluída')).toBeInTheDocument();
    // O Esc é do diálogo: ele fecha a confirmação, e o painel continua aberto.
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    await waitFor(() => expect(screen.getByRole('button', { name: 'Remover' })).toHaveFocus());
  });

  it('depois de openRef.open, Fechar devolve o foco a quem estava focado', async () => {
    const ref = createRef<FlowBuilderHandle>();
    render(
      <>
        <button type="button">Problema no aviso</button>
        <Harness openRef={ref} />
      </>,
    );
    const outside = screen.getByRole('button', { name: 'Problema no aviso' });
    outside.focus();

    act(() => ref.current!.open({ kind: 'step', uid: 'vistoria' }));
    fireEvent.click(screen.getByRole('button', { name: 'Fechar' }));

    expect(outside).toHaveFocus();
  });

  it('só pelo teclado, com o diagrama: criar, duplicar, ligar e remover sem perder o foco', async () => {
    await renderBuilder();
    await keyboardFlowScript(userEvent.setup(), {
      stepName: 'Nome da etapa',
      transitionLabel: 'Rótulo do botão',
    });
  });

  it('a mesma frase anunciada duas vezes seguidas muda o texto da região, para ser lida de novo', async () => {
    await renderBuilder();
    const add = screen.getAllByRole('button', { name: 'Adicionar etapa' })[0]!;

    fireEvent.click(add);
    const first = screen.getByRole('status').textContent;
    fireEvent.click(within(panelByTitle('Etapa nova')).getByRole('button', { name: 'Fechar' }));
    fireEvent.click(add);
    const second = screen.getByRole('status').textContent;

    expect(first?.trim()).toBe(second?.trim());
    expect(first).not.toBe(second);
  });

  it('BUG-04: o nome padrão da etapa nova vem selecionado, e digitar o substitui', async () => {
    await renderBuilder();

    fireEvent.click(screen.getAllByRole('button', { name: 'Adicionar etapa' })[0]!);

    const input = screen.getByLabelText<HTMLInputElement>('Nome da etapa');
    await waitFor(() => expect(input).toHaveFocus());
    expect(input.selectionStart).toBe(0);
    expect(input.selectionEnd).toBe(input.value.length);
  });

  it('BUG-06: etapa sem nome é "Etapa sem nome" no desenho, no índice e no painel', async () => {
    await renderBuilder();

    fireEvent.click(indexRow('Vistoria'));
    fireEvent.change(screen.getByLabelText('Nome da etapa'), { target: { value: '' } });

    await waitFor(() => expect(diagramStep(/^Etapa sem nome, tipo Campo/)).toBeInTheDocument());
    expect(within(diagramStep(/^Etapa sem nome/)).getByText('Etapa sem nome')).toBeInTheDocument();
    expect(indexRow('Etapa sem nome')).toBeInTheDocument();
    expect(panelByTitle('Etapa sem nome')).toBeInTheDocument();
  });
});
