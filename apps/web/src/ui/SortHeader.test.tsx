import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { ariaSort } from '../lists/queue-sort';
import { SortHeader } from './SortHeader';

describe('SortHeader', () => {
  it('is a button that says the action and sorts by its column', () => {
    const onSort = vi.fn();
    render(
      <SortHeader
        label="Prazo"
        sortName="prazo"
        column="due"
        choice={{ sort: 'opened', order: 'desc' }}
        onSort={onSort}
      />,
    );
    const button = screen.getByRole('button', { name: 'Ordenar por prazo' });
    expect(button).toHaveTextContent('Prazo');
    fireEvent.click(button);
    expect(onSort).toHaveBeenCalledWith('due');
  });
});

describe('ariaSort', () => {
  it('tells the direction only on the active column', () => {
    expect(ariaSort({ sort: 'due', order: 'asc' }, 'due')).toBe('ascending');
    expect(ariaSort({ sort: 'opened', order: 'desc' }, 'opened')).toBe('descending');
    expect(ariaSort({ sort: 'opened', order: 'desc' }, 'due')).toBeUndefined();
  });
});
