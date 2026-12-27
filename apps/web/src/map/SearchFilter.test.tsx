import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { filterOptions } from './search-filter';
import { SearchFilter, type SearchFilterOption } from './SearchFilter';

const OPTIONS: SearchFilterOption[] = [
  { value: '', label: 'todos' },
  { value: 'alti', label: 'Altiplanalto' },
  { value: 'agua', label: 'Bairro Água Branca' },
  { value: 'centro', label: 'Centro' },
  { value: 'planalto', label: 'Setor Planalto' },
  { value: '__none__', label: 'Sem bairro' },
];

function Harness() {
  const [value, setValue] = useState('');
  const label = OPTIONS.find((option) => option.value === value)?.label ?? 'todos';
  return (
    <>
      <SearchFilter
        name="Bairro"
        valueLabel={label}
        value={value}
        options={OPTIONS}
        pinnedLast={1}
        onChange={setValue}
      />
      <output data-testid="value">{value}</output>
    </>
  );
}

const optionNames = () =>
  within(screen.getByRole('listbox', { name: 'Bairro' }))
    .getAllByRole('option')
    .map((option) => option.textContent);

describe('filterOptions', () => {
  it('ignores accents and case and puts word starts first', () => {
    expect(filterOptions(OPTIONS, 'agua branca').map((o) => o.value)).toEqual(['agua']);
    expect(filterOptions(OPTIONS, 'PLANALTO').map((o) => o.value)).toEqual(['planalto', 'alti']);
    expect(filterOptions(OPTIONS, '  ')).toHaveLength(OPTIONS.length);
  });

  it('orders name starts, then word starts, then the rest (A328)', () => {
    const options = [
      { value: 'goia', label: 'Bairro Goiá Setor Veloso' },
      { value: 'alto', label: 'Altosetor' },
      { value: 'aero', label: 'Setor Aeroporto' },
    ];
    expect(filterOptions(options, 'setor').map((o) => o.value)).toEqual(['aero', 'goia', 'alto']);
  });
});

describe('SearchFilter (A291)', () => {
  it('shows "todos" first and "Sem bairro" last; the search lists only matches and Enter picks', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /^Bairro: todos/ }));
    const search = screen.getByRole('combobox', { name: 'Buscar bairro' });
    expect(search).toHaveFocus();
    expect(optionNames()).toEqual(OPTIONS.map((option) => option.label));
    await user.type(search, 'planalto');
    expect(optionNames()).toEqual(['Setor Planalto', 'Altiplanalto']);
    await user.keyboard('{Enter}');
    expect(screen.getByTestId('value')).toHaveTextContent('planalto');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByRole('button', { name: /^Bairro: Setor Planalto/ })).toBeInTheDocument();
  });

  it('Esc closes without changing the value', async () => {
    const user = userEvent.setup();
    render(<Harness />);
    await user.click(screen.getByRole('button', { name: /^Bairro:/ }));
    await user.type(screen.getByRole('combobox', { name: 'Buscar bairro' }), 'centro');
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).toBeNull();
    expect(screen.getByTestId('value')).toHaveTextContent('');
    expect(screen.getByRole('button', { name: /^Bairro: todos/ })).toHaveFocus();
  });
});
