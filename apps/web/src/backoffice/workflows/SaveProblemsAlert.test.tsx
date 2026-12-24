import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { generalProblem } from '../../workflow/builder/problems';
import { SaveProblemsAlert } from './SaveProblemsAlert';

describe('SaveProblemsAlert', () => {
  it('lista os problemas dentro da região de alerta', () => {
    render(
      <SaveProblemsAlert
        problems={[
          'Transição 3 ("Concluir"): escolha ao menos um perfil autorizado.',
          'Outro.',
        ].map(generalProblem)}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(within(alert).getByText('O rascunho não foi salvo. Corrija:')).toBeInTheDocument();
    expect(
      within(alert)
        .getAllByRole('listitem')
        .map((li) => li.textContent),
    ).toEqual(['Transição 3 ("Concluir"): escolha ao menos um perfil autorizado.', 'Outro.']);
  });

  it('mantém a região de alerta montada e vazia quando não há problemas', () => {
    const { rerender } = render(<SaveProblemsAlert problems={null} />);
    const alert = screen.getByRole('alert');
    expect(alert).toBeEmptyDOMElement();

    rerender(<SaveProblemsAlert problems={[]} />);
    expect(screen.getByRole('alert')).toBe(alert);
    expect(alert).toBeEmptyDOMElement();

    rerender(<SaveProblemsAlert problems={['Etapa 1: nome.'].map(generalProblem)} />);
    expect(screen.getByRole('alert')).toBe(alert);
    expect(within(alert).getByRole('list')).toBeInTheDocument();
  });

  it('mostra uma vez a frase repetida', () => {
    render(
      <SaveProblemsAlert problems={['Chave repetida.', 'Chave repetida.'].map(generalProblem)} />,
    );

    expect(screen.getAllByRole('listitem')).toHaveLength(1);
  });

  it('aceita outro título, para o template', () => {
    render(
      <SaveProblemsAlert
        problems={['x'].map(generalProblem)}
        title="A versão não foi publicada. Corrija:"
      />,
    );

    expect(screen.getByText('A versão não foi publicada. Corrija:')).toBeInTheDocument();
  });

  it('rola até o quadro e leva o foco a ele quando há problemas, e não quando está vazio', () => {
    const original = Element.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    const { rerender } = render(<SaveProblemsAlert problems={null} />);
    const alert = screen.getByRole('alert');
    expect(scrollIntoView).not.toHaveBeenCalled();
    expect(alert).not.toHaveAttribute('tabindex');

    rerender(<SaveProblemsAlert problems={['Etapa 1: nome.'].map(generalProblem)} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.calls[0]![0]).toMatchObject({ block: 'start' });
    expect(alert).toHaveFocus();
    expect(alert).toHaveAttribute('tabindex', '-1');

    rerender(<SaveProblemsAlert problems={[]} />);
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
  });
});
