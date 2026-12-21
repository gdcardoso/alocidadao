import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { Dialog, DialogCancelButton } from './Dialog';

function Harness({ onClose }: { onClose?: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" onClick={() => setOpen(true)}>
        Abrir
      </button>
      {open ? (
        <Dialog
          title="Teste"
          onClose={() => {
            onClose?.();
            setOpen(false);
          }}
          footer={<button type="button">Confirmar</button>}
        >
          <input aria-label="Campo" />
        </Dialog>
      ) : null}
    </>
  );
}

describe('Dialog', () => {
  it('keeps Esc and the Tab trap after focus leaves the dialog, and returns focus', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<Harness onClose={onClose} />);
    const opener = screen.getByRole('button', { name: 'Abrir' });
    await user.click(opener);
    expect(screen.getByLabelText('Campo')).toHaveFocus();

    // Foco perdido (ex.: clique no fundo): Tab volta para dentro da janela, no primeiro item.
    (document.activeElement as HTMLElement).blur();
    expect(document.body).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('button', { name: 'Fechar' })).toHaveFocus();
    await user.tab({ shift: true });
    expect(screen.getByRole('button', { name: 'Confirmar' })).toHaveFocus();

    (document.activeElement as HTMLElement).blur();
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
  });

  it('only the top dialog answers Esc', async () => {
    const user = userEvent.setup();
    const outer = vi.fn();
    const inner = vi.fn();
    render(
      <Dialog title="Fora" onClose={outer}>
        <p>fora</p>
        <Dialog title="Dentro" onClose={inner}>
          <p>dentro</p>
        </Dialog>
      </Dialog>,
    );
    await user.keyboard('{Escape}');
    expect(inner).toHaveBeenCalledTimes(1);
    expect(outer).not.toHaveBeenCalled();
  });
});

function DirtyHarness({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState('');
  return (
    <Dialog
      title="Recusar"
      onClose={onClose}
      dirty={text.trim() !== ''}
      footer={<DialogCancelButton />}
    >
      <input type="checkbox" aria-label="Fotos" />
      <textarea aria-label="Motivo" value={text} onChange={(e) => setText(e.target.value)} />
    </Dialog>
  );
}

describe('Dialog with typed text', () => {
  it('closes right away while nothing was typed', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<DirtyHarness onClose={onClose} />);
    await user.keyboard('{Escape}');
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('asks before discarding on Esc, x and Cancelar; "Continuar escrevendo" keeps the text', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();
    render(<DirtyHarness onClose={onClose} />);
    const field = screen.getByLabelText('Motivo');
    await user.type(field, 'Fora da área do município');

    // Esc pergunta, com o foco em "Continuar escrevendo"; Esc de novo volta ao campo.
    await user.keyboard('{Escape}');
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText('Descartar o que você escreveu?')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Continuar escrevendo' })).toHaveFocus();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(field).toHaveFocus());
    expect(field).toHaveValue('Fora da área do município');

    // Durante a pergunta, o x faz o mesmo que o Esc: volta a escrever.
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    await waitFor(() => expect(field).toHaveFocus());
    expect(screen.queryByText('Descartar o que você escreveu?')).not.toBeInTheDocument();

    // O x também pergunta, e "Continuar escrevendo" volta ao texto, não ao x.
    await user.click(screen.getByRole('button', { name: 'Fechar' }));
    // Durante a pergunta, o corpo fica inerte: Tab não chega ao campo nem muda o alvo da volta.
    expect(field.closest('[inert]')).not.toBeNull();
    await user.click(screen.getByRole('button', { name: 'Continuar escrevendo' }));
    await waitFor(() => expect(field).toHaveFocus());
    expect(onClose).not.toHaveBeenCalled();
    // Com o foco numa caixa de marcar antes do Esc, a volta ainda é ao texto.
    await user.click(screen.getByLabelText('Fotos'));
    await user.keyboard('{Escape}');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(field).toHaveFocus());
    // Do Cancelar (que sai com o rodapé), "Continuar escrevendo" volta ao campo de texto.
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Continuar escrevendo' }));
    await waitFor(() => expect(field).toHaveFocus());
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Descartar' }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
