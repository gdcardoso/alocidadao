import { ACTIVITY_ICON_OPTIONS } from '@alocidadao/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { IconPicker } from './IconPicker';

function Harness({ initial = 'construction' }: { initial?: string }) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <span id="label">Ícone</span>
      <IconPicker value={value} onChange={setValue} iconGroup="environment" labelledBy="label" />
    </>
  );
}

describe('IconPicker', () => {
  it('mostra todos os ícones da lista fixa, com o escolhido marcado', () => {
    render(<Harness />);
    const group = screen.getByRole('radiogroup', { name: 'Ícone' });
    expect(group.querySelectorAll('[role="radio"]')).toHaveLength(ACTIVITY_ICON_OPTIONS.length);
    expect(screen.getByRole('radio', { name: 'Obra na via' })).toHaveAttribute(
      'aria-checked',
      'true',
    );
    expect(screen.getByText('Obra na via', { selector: 'strong' })).toBeVisible();
  });

  it('a busca filtra pelo nome, sem acento', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.type(screen.getByRole('searchbox', { name: 'Buscar ícone' }), 'lampada');
    expect(screen.getByRole('radio', { name: 'Lâmpada' })).toBeVisible();
    expect(screen.queryByRole('radio', { name: 'Obra na via' })).not.toBeInTheDocument();
    await user.clear(screen.getByRole('searchbox', { name: 'Buscar ícone' }));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar ícone' }), 'xyz');
    expect(screen.getByText('Nenhum ícone com “xyz”.')).toBeVisible();
  });

  it('uma parada de Tab; as setas escolhem o vizinho', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    const radios = screen.getAllByRole('radio');
    expect(radios.filter((radio) => radio.tabIndex === 0)).toHaveLength(1);
    radios[0]!.focus();
    await user.keyboard('{ArrowRight}');
    const second = ACTIVITY_ICON_OPTIONS[1]!.label;
    expect(screen.getByRole('radio', { name: second })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: second })).toHaveFocus();
    await user.keyboard('{End}');
    const last = ACTIVITY_ICON_OPTIONS.at(-1)!.label;
    expect(screen.getByRole('radio', { name: last })).toHaveFocus();
    await user.keyboard('{Home}');
    expect(screen.getByRole('radio', { name: ACTIVITY_ICON_OPTIONS[0]!.label })).toHaveFocus();
  });
});
