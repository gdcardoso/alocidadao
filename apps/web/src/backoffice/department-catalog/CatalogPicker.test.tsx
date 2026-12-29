import { screen } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { selectedCountLabel } from './catalog-labels';
import { CatalogPicker } from './CatalogPicker';
import { catalogEntry, renderWithBackoffice } from './test-helpers';

const obras = catalogEntry('Obras', { description: 'Pavimentação e drenagem' });
const saude = catalogEntry('Saúde');
const meio = catalogEntry('Meio Ambiente');
const inativa = catalogEntry('Turismo', { active: false });
const ligada = catalogEntry('Educação');
const entries = [obras, saude, meio, inativa, ligada];

function Harness({
  onChange,
  renderNoMatch,
}: {
  onChange?: (ids: string[]) => void;
  renderNoMatch?: (query: string) => React.ReactNode;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set());
  return (
    <CatalogPicker
      label="Secretarias"
      entries={entries}
      selected={selected}
      hidden={new Set([ligada.id])}
      renderNoMatch={renderNoMatch}
      onChange={(next) => {
        setSelected(next);
        onChange?.([...next]);
      }}
    />
  );
}

describe('CatalogPicker', () => {
  it('lista só as ativas que não estão ocultas, com o nome como rótulo da caixa', () => {
    renderWithBackoffice(<Harness />);
    expect(screen.getByRole('group', { name: 'Secretarias' })).toBeVisible();
    expect(screen.getByRole('checkbox', { name: 'Saúde' })).not.toBeChecked();
    expect(screen.getByRole('checkbox', { name: 'Meio Ambiente' })).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: 'Turismo' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Educação' })).not.toBeInTheDocument();
  });

  it('a descrição descreve a caixa e o contador é anunciado', () => {
    renderWithBackoffice(<Harness />);
    expect(screen.getByRole('checkbox', { name: 'Obras' })).toHaveAccessibleDescription(
      'Pavimentação e drenagem',
    );
    expect(screen.getByText('Nenhuma secretaria marcada')).toHaveAttribute('aria-live', 'polite');
  });

  it('a busca filtra sem tirar o foco, ignorando acentos e maiúsculas', async () => {
    const { user } = renderWithBackoffice(<Harness />);
    const search = screen.getByRole('searchbox', { name: 'Buscar em Secretarias' });
    await user.click(search);
    await user.type(search, 'SAUDE');
    expect(search).toHaveFocus();
    expect(screen.getByRole('checkbox', { name: 'Saúde' })).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: 'Meio Ambiente' })).not.toBeInTheDocument();

    await user.clear(search);
    await user.type(search, 'zzz');
    expect(search).toHaveFocus();
    expect(screen.getByRole('status')).toHaveTextContent(
      'Nenhuma secretaria encontrada para “zzz”.',
    );
  });

  it('sem resultado, quem usa pode oferecer algo com o texto buscado', async () => {
    const { user } = renderWithBackoffice(
      <Harness renderNoMatch={(query) => <button type="button">Criar “{query}”</button>} />,
    );
    await user.type(screen.getByRole('searchbox'), '  Zeladoria ');
    expect(screen.getByRole('button', { name: 'Criar “Zeladoria”' })).toBeVisible();
  });

  it('marca pelo teclado e o contador acompanha', async () => {
    const onChange = vi.fn();
    const { user } = renderWithBackoffice(<Harness onChange={onChange} />);
    const search = screen.getByRole('searchbox');
    await user.click(search);
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Obras' })).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('checkbox', { name: 'Saúde' })).toHaveFocus();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith([saude.id]);
    expect(screen.getByText('1 secretaria marcada')).toBeVisible();
    await user.tab();
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith([saude.id, meio.id]);
    await user.keyboard(' ');
    expect(onChange).toHaveBeenLastCalledWith([saude.id]);
  });

  it('textos do contador', () => {
    expect(selectedCountLabel(0)).toBe('Nenhuma secretaria marcada');
    expect(selectedCountLabel(1)).toBe('1 secretaria marcada');
    expect(selectedCountLabel(4)).toBe('4 secretarias marcadas');
  });
});
