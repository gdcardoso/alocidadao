import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { formatTyped, maskTyped, monthWeeks, parseTyped, shiftMonths } from './date-picker';
import { DatePicker } from './DatePicker';
import { Dialog } from './Dialog';

function Harness({
  initial = '',
  onChange,
  ...props
}: {
  initial?: string;
  onChange?: (value: string) => void;
  min?: string;
  max?: string;
  clearable?: boolean;
}) {
  const [value, setValue] = useState(initial);
  return (
    <>
      <label htmlFor="d">Prazo</label>
      <DatePicker
        id="d"
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange?.(next);
        }}
        {...props}
      />
      <output data-testid="value">{value}</output>
    </>
  );
}

describe('date-picker helpers', () => {
  it('masks, parses and formats dd/mm/aaaa', () => {
    expect(maskTyped('01112026')).toBe('01/11/2026');
    expect(maskTyped('0111')).toBe('01/11');
    expect(maskTyped('ab01/1')).toBe('01/1');
    expect(parseTyped('01/11/2026')).toBe('2026-11-01');
    expect(parseTyped('31/02/2026')).toBeNull();
    expect(parseTyped('01/11/26')).toBeNull();
    expect(formatTyped('2026-11-01')).toBe('01/11/2026');
    expect(formatTyped('')).toBe('');
  });

  it('builds weeks from sunday and keeps the day when shifting months', () => {
    // 1 nov 2026 é domingo: a primeira semana começa nele.
    expect(monthWeeks('2026-11-15')[0]![0]).toBe('2026-11-01');
    expect(monthWeeks('2026-11-15')).toHaveLength(5);
    expect(shiftMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(shiftMonths('2026-03-10', -12)).toBe('2025-03-10');
  });
});

describe('DatePicker', () => {
  it('typing dd/mm/aaaa sends the ISO date only when complete', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(<Harness onChange={onChange} />);
    const field = screen.getByLabelText('Prazo');
    await user.type(field, '0111');
    expect(field).toHaveValue('01/11');
    expect(onChange).not.toHaveBeenCalled();
    await user.type(field, '2026');
    expect(field).toHaveValue('01/11/2026');
    expect(onChange).toHaveBeenLastCalledWith('2026-11-01');
  });

  it('on blur, day and month take the current year; a wrong date stays marked with the reason (A290)', async () => {
    const user = userEvent.setup();
    render(<Harness initial="2026-11-01" />);
    const field = screen.getByLabelText('Prazo');
    expect(field).toHaveValue('01/11/2026');
    await user.clear(field);
    expect(screen.getByTestId('value')).toHaveTextContent('');
    await user.type(field, '1203');
    await user.tab();
    expect(field).toHaveValue('12/03/2026');
    expect(screen.getByTestId('value')).toHaveTextContent('2026-03-12');

    await user.clear(field);
    await user.type(field, '31022026');
    await user.tab();
    expect(field).toHaveValue('31/02/2026');
    expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(field).toHaveAccessibleDescription(
      '31/02/2026 não existe: fevereiro de 2026 vai até o dia 28.',
    );

    await user.clear(field);
    await user.type(field, '1');
    await user.tab();
    expect(field).toHaveAccessibleDescription('Data incompleta: use dd/mm/aaaa.');
  });

  it('names the calendar button after the field (A311)', () => {
    render(<DatePicker id="x" value="" onChange={() => {}} label="Fim da vigência" />);
    expect(
      screen.getByRole('button', { name: 'Abrir calendário: Fim da vigência' }),
    ).toBeInTheDocument();
  });

  it('the calendar opens on the value, moves with the keyboard and picks with Enter', async () => {
    const user = userEvent.setup();
    render(<Harness initial="2026-11-10" />);
    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    const calendar = screen.getByRole('dialog', { name: 'novembro de 2026' });
    expect(
      within(calendar).getByRole('button', { name: 'terça-feira, 10 de novembro de 2026' }),
    ).toHaveFocus();
    await user.keyboard('{ArrowRight}{ArrowDown}');
    expect(
      within(calendar).getByRole('button', { name: 'quarta-feira, 18 de novembro de 2026' }),
    ).toHaveFocus();
    await user.keyboard('{PageDown}');
    expect(screen.getByRole('dialog', { name: 'dezembro de 2026' })).toBeInTheDocument();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByTestId('value')).toHaveTextContent('2026-12-18');
    expect(screen.getByLabelText('Prazo')).toHaveValue('18/12/2026');
    expect(screen.getByLabelText('Prazo')).toHaveFocus();
  });

  it('days out of range are not picked; Limpar empties a clearable field', async () => {
    const user = userEvent.setup();
    render(<Harness initial="2026-11-10" min="2026-11-05" clearable />);
    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    const early = screen.getByRole('button', { name: 'quarta-feira, 4 de novembro de 2026' });
    expect(early).toHaveAttribute('aria-disabled', 'true');
    await user.click(early);
    expect(screen.getByTestId('value')).toHaveTextContent('2026-11-10');
    await user.click(screen.getByRole('button', { name: 'Limpar' }));
    expect(screen.getByTestId('value')).toHaveTextContent('');
  });

  it('Esc closes only the calendar, not the dialog around it', async () => {
    const onClose = vi.fn();
    const user = userEvent.setup();
    render(
      <Dialog title="Mudar prazo" onClose={onClose}>
        <Harness initial="2026-11-10" />
      </Dialog>,
    );
    await user.click(screen.getByRole('button', { name: 'Abrir calendário' }));
    expect(screen.getByRole('dialog', { name: 'novembro de 2026' })).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'novembro de 2026' })).not.toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByLabelText('Prazo')).toHaveFocus();
  });
});
