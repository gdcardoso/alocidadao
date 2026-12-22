import type { ReviewDetail } from '@alocidadao/shared';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ReworkDialog } from './ReworkDialog';

const photoA = 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const photoB = 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const review = {
  agentName: 'João Pereira',
  teamName: 'Equipe Obras – Centro',
  activeRequestCount: 2,
  categoryName: 'Buraco na via',
  address: 'Rua das Flores, 120',
  pendingPhotos: [
    { id: photoA, url: 'https://x/a.jpg' },
    { id: photoB, url: 'https://x/b.jpg' },
  ],
} as ReviewDetail;

describe('ReworkDialog', () => {
  it('rework dialog needs a reason and a message and sends discarded photos', async () => {
    const onConfirm = vi.fn();
    const user = userEvent.setup();
    render(
      <ReworkDialog review={review} pending={false} onCancel={vi.fn()} onConfirm={onConfirm} />,
    );

    expect(screen.getByText('João Pereira · Buraco na via · Rua das Flores, 120')).toBeVisible();
    const send = screen.getByRole('button', { name: 'Devolver' });
    expect(send).toBeDisabled();
    // Desativado, o rodapé diz o que falta, na ordem do formulário.
    expect(screen.getByText('Marque o que precisa ajustar.')).toBeVisible();
    // O efeito desde a abertura, com a equipe e quem recebe a mensagem.
    expect(
      screen.getByText(
        /^A atividade volta para .+ ajustar, e João Pereira recebe a sua mensagem; /,
      ),
    ).toBeVisible();
    expect(send).toHaveAccessibleDescription('Marque o que precisa ajustar.');

    await user.click(screen.getByRole('checkbox', { name: 'Tirar novas fotos' }));
    expect(send).toBeDisabled();
    expect(screen.getByText('Escreva a mensagem para o agente.')).toBeVisible();
    expect(screen.getByLabelText('Mensagem para o agente')).toHaveAccessibleDescription(
      'Escreva a mensagem para o agente.',
    );

    const message = screen.getByLabelText('Mensagem para o agente');
    await user.type(message, '  ab ');
    expect(send).toBeDisabled();
    expect(screen.getByText('Escreva pelo menos 3 caracteres na mensagem.')).toBeVisible();
    await user.type(message, 'c');
    expect(send).toBeEnabled();
    expect(send).not.toHaveAccessibleDescription();

    await user.click(screen.getByRole('checkbox', { name: 'Descartar foto 2' }));
    await user.click(send);
    expect(onConfirm).toHaveBeenCalledWith({
      reasons: ['new_photos'],
      discardedPhotoIds: [photoB],
      message: 'ab c',
    });
  });

  it('hides the photo section without pending photos', () => {
    render(
      <ReworkDialog
        review={{ ...review, pendingPhotos: [] }}
        pending={false}
        onCancel={vi.fn()}
        onConfirm={vi.fn()}
      />,
    );
    expect(screen.queryByText('Fotos que não servem')).not.toBeInTheDocument();
  });
});
