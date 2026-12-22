import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { ToastProvider } from '../ui/Toast';
import { AgentAppNotice } from './AgentAppNotice';

vi.mock('../api', () => ({ api: { publicAgentApp: vi.fn() } }));

const APK = 'https://homolog.test/app/alocidadao-homolog.apk';

function renderNotice() {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <ToastProvider>
        <AgentAppNotice />
      </ToastProvider>
    </QueryClientProvider>,
  );
}

function mockClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, 'clipboard', {
    configurable: true,
    value: { writeText: vi.fn(writeText) },
  });
  return navigator.clipboard.writeText as ReturnType<typeof vi.fn>;
}

beforeEach(() => {
  vi.mocked(api.publicAgentApp).mockResolvedValue({ androidUrl: APK, androidIsApk: true });
});

afterEach(() => {
  Reflect.deleteProperty(navigator, 'clipboard');
});

describe('AgentAppNotice', () => {
  it('copies the configured link and confirms on screen', async () => {
    // O user-event instala a própria área de transferência: o mock vem depois dele.
    const user = userEvent.setup();
    const writeText = mockClipboard(async () => undefined);
    renderNotice();

    await user.click(await screen.findByRole('button', { name: 'Copiar link' }));

    expect(writeText).toHaveBeenCalledWith(APK);
    expect(
      await screen.findByText(
        'Link do app copiado. Mande para o agente, pelo WhatsApp por exemplo.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('shows the link to copy by hand when the browser refuses', async () => {
    const user = userEvent.setup();
    mockClipboard(async () => {
      throw new Error('denied');
    });
    renderNotice();

    await user.click(await screen.findByRole('button', { name: 'Copiar link' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Não foi possível copiar. Copie o link:');
    expect(alert).toHaveTextContent(APK);
  });

  it('without the clipboard API (page outside https), also shows the link', async () => {
    const user = userEvent.setup();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: undefined });
    renderNotice();

    await user.click(await screen.findByRole('button', { name: 'Copiar link' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(APK);
  });

  it('a store link opens in a new tab instead of downloading', async () => {
    vi.mocked(api.publicAgentApp).mockResolvedValue({
      androidUrl: 'https://play.google.com/store/apps/details?id=br.alocidadao',
      androidIsApk: false,
    });
    renderNotice();
    const link = await screen.findByRole('link', { name: 'Baixar o app (Android)' });
    expect(link).not.toHaveAttribute('download');
    expect(link).toHaveAttribute('target', '_blank');
  });
});
