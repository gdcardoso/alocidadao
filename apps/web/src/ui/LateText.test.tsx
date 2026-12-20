import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { LateText } from './LateText';

describe('LateText', () => {
  it('worst: one sentence for screen readers, without repeating "atrasada"', () => {
    const { container } = render(<LateText band="worst">Atrasada há 46 dias</LateText>);
    const late = container.querySelector('[data-late="true"]');
    expect(late).toHaveTextContent('Atrasada há 46 dias (entre as mais atrasadas desta lista)');
    // O marcador visual fica fora da árvore de acessibilidade e sem dica de mouse.
    const mark = screen.getByText('Mais atrasada');
    expect(mark.closest('[aria-hidden="true"]')).not.toBeNull();
    expect(mark.closest('[title]')).toBeNull();
  });

  it('late: says "(atrasada)" for screen readers and has no marker', () => {
    render(<LateText band="late">Atrasada há 10 dias</LateText>);
    expect(screen.getByText('(atrasada)', { exact: false })).toBeInTheDocument();
    expect(screen.queryByText('Mais atrasada')).not.toBeInTheDocument();
  });
});
