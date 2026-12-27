import { act, fireEvent, render, screen } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ToastProvider, useToast } from './Toast';

function Trigger({ onExpire }: { onExpire: () => void }) {
  const { show } = useToast();
  return (
    <button
      onClick={() =>
        show('Roteiro criado.', {
          durationMs: 8000,
          action: { label: 'Desfazer', onClick: vi.fn() },
          onExpire,
        })
      }
    >
      Mostrar
    </button>
  );
}

function Harness({ onExpire }: { onExpire: () => void }) {
  const flushRef = useRef<(() => void) | null>(null);
  return (
    <ToastProvider flushRef={flushRef}>
      <Trigger onExpire={onExpire} />
      <button onClick={() => flushRef.current?.()}>Sair</button>
    </ToastProvider>
  );
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('aviso com Desfazer (J02)', () => {
  it('o flush manda a ação adiada na hora, como ao sair da conta', () => {
    const onExpire = vi.fn();
    render(<Harness onExpire={onExpire} />);
    act(() => screen.getByRole('button', { name: 'Mostrar' }).click());
    expect(onExpire).not.toHaveBeenCalled();
    act(() => screen.getByRole('button', { name: 'Sair' }).click());
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Roteiro criado.')).not.toBeInTheDocument();
    // Não roda de novo quando o tempo acabaria.
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
  });

  it('o mouse parado sobre o aviso não segura a ação; mexer, sim', () => {
    const onExpire = vi.fn();
    render(<Harness onExpire={onExpire} />);
    act(() => screen.getByRole('button', { name: 'Mostrar' }).click());
    const toast = screen.getByRole('status');
    fireEvent.mouseEnter(toast);
    act(() => {
      vi.advanceTimersByTime(8000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);

    act(() => screen.getByRole('button', { name: 'Mostrar' }).click());
    fireEvent.pointerMove(screen.getByRole('status'));
    act(() => {
      vi.advanceTimersByTime(10_000);
    });
    expect(onExpire).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toHaveAttribute('data-paused', 'true');
  });

  it('fechar a aba com a ação pendente pede confirmação ao navegador', () => {
    render(<Harness onExpire={vi.fn()} />);
    const before = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(before);
    expect(before.defaultPrevented).toBe(false);
    act(() => screen.getByRole('button', { name: 'Mostrar' }).click());
    const during = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(during);
    expect(during.defaultPrevented).toBe(true);
  });
});
