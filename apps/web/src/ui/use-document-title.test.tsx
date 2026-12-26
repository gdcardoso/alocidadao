import { render } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useDocumentTitle, useDocumentTitlePrefix } from './use-document-title';

function Page({ title, opened }: { title: string; opened: string | null }) {
  useDocumentTitle(title);
  return opened ? <Drawer label={opened} /> : null;
}

function Drawer({ label }: { label: string }) {
  useDocumentTitlePrefix(label);
  return null;
}

describe('título da aba do navegador', () => {
  it('diz a tela e, com a gaveta aberta, a ocorrência na frente; ao fechar, volta', () => {
    const { rerender } = render(<Page title="Em atendimento" opened={null} />);
    expect(document.title).toBe('Em atendimento — Alô Cidadão');
    rerender(<Page title="Em atendimento" opened="Buraco na via, Rua 10" />);
    expect(document.title).toBe('Buraco na via, Rua 10 · Em atendimento — Alô Cidadão');
    rerender(<Page title="Em atendimento" opened={null} />);
    expect(document.title).toBe('Em atendimento — Alô Cidadão');
  });
});
