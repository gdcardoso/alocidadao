import type { PanelNotification, PanelNotificationsResponse } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { NotificationBell } from './NotificationBell';
import { PanelValueContext, type PanelValue } from './use-panel';

vi.mock('../api', () => ({
  api: {
    panelNotifications: vi.fn(),
    panelReadNotification: vi.fn(),
    panelReadAllNotifications: vi.fn(),
  },
}));

const notifications = vi.mocked(api.panelNotifications);
const readOne = vi.mocked(api.panelReadNotification);
const readAll = vi.mocked(api.panelReadAllNotifications);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const occurrenceId = '11111111-1111-4111-8111-111111111111';
const workOrderId = '22222222-2222-4222-8222-222222222222';

function notification(overrides: Partial<PanelNotification> = {}): PanelNotification {
  return {
    id: '33333333-3333-4333-8333-333333333333',
    kind: 'occurrence_new',
    protocol: 'AC-2026-000123',
    text: 'Ocorrência AC-2026-000123: chegou na triagem',
    occurrenceId,
    workOrderId: null,
    createdAt: new Date(Date.now() - 5 * 60_000).toISOString(),
    readAt: null,
    ...overrides,
  };
}

function response(items: PanelNotification[]): PanelNotificationsResponse {
  return { items, unreadCount: items.filter((item) => !item.readAt).length };
}

function Where() {
  const location = useLocation();
  return <p data-testid="where">{location.pathname + location.search}</p>;
}

function renderBell(support: PanelValue['support'] = null) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const value = { tenantId, context: {}, counts: undefined, support } as unknown as PanelValue;
  return render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <PanelValueContext.Provider value={value}>
          <MemoryRouter initialEntries={['/mapa']}>
            <NotificationBell />
            <button type="button">Depois do sino</button>
            <Where />
          </MemoryRouter>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  readOne.mockResolvedValue(undefined);
  readAll.mockResolvedValue(undefined);
});

afterEach(() => {
  vi.useRealTimers();
});

describe('NotificationBell', () => {
  it('shows the unread count and the list with relative time', async () => {
    notifications.mockResolvedValue(
      response([
        notification(),
        notification({
          id: '44444444-4444-4444-8444-444444444444',
          text: 'Relato AC-2026-000124: cancelado pelo cidadão',
          kind: 'request_cancelled',
          readAt: new Date().toISOString(),
        }),
      ]),
    );
    renderBell();
    const bell = await screen.findByRole('button', { name: /^Avisos/ });
    expect(await within(bell).findByText('1')).toBeInTheDocument();
    expect(bell).toHaveAccessibleName('Avisos, 1 não lido');
    await userEvent.click(bell);
    expect(screen.getByText('Ocorrência AC-2026-000123: chegou na triagem')).toBeVisible();
    expect(screen.getByText('Relato AC-2026-000124: cancelado pelo cidadão')).toBeVisible();
    expect(screen.getAllByText('há 5 min')).toHaveLength(2);
  });

  it.each([
    ['work_order_completed', { workOrderId }, `/revisao?atividade=${workOrderId}`],
    ['work_order_impeded', { workOrderId }, `/impedimentos?atividade=${workOrderId}`],
    ['occurrence_new', {}, `/triagem?ocorrencia=${occurrenceId}`],
    ['request_contested', {}, `/solicitacoes?ocorrencia=${occurrenceId}`],
    ['request_cancelled', {}, `/solicitacoes?ocorrencia=${occurrenceId}`],
    ['field_report_received', { workOrderId }, `/mapa?ocorrencia=${occurrenceId}`],
  ] as const)(
    'clicking an item marks it read and navigates to its place (%s)',
    async (kind, extra, path) => {
      const item = notification({ kind, text: `Aviso ${kind}`, ...extra });
      notifications.mockResolvedValue(response([item]));
      renderBell();
      await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
      await userEvent.click(await screen.findByText(`Aviso ${kind}`));
      expect(readOne).toHaveBeenCalledWith(tenantId, item.id);
      expect(screen.getByTestId('where')).toHaveTextContent(path);
    },
  );

  it('aviso de ocorrência já encerrada diz isso e sai do destaque de não lido', async () => {
    notifications.mockResolvedValue(
      response([
        notification({ occurrenceStatus: 'triage' }),
        notification({
          id: '55555555-5555-4555-8555-555555555555',
          kind: 'work_order_completed',
          text: 'Ocorrência AC-2026-000125: atividade concluída com fotos',
          occurrenceStatus: 'completed',
        }),
      ]),
    );
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
    const open = screen.getByRole('button', { name: /chegou na triagem/ });
    const done = screen.getByRole('button', { name: /concluída com fotos/ });
    expect(open.className).toMatch(/unread/);
    expect(done.className).not.toMatch(/unread/);
    expect(within(done).getByText('há 5 min · Ocorrência já concluída')).toBeInTheDocument();
    expect(within(open).queryByText(/Ocorrência já/)).not.toBeInTheDocument();
    // O que pede ação vem antes; o encerrado fica no grupo do fim.
    expect(screen.getByRole('list', { name: 'Pedem ação' })).toContainElement(open);
    const doneList = screen.getByRole('list', { name: 'Já encerradas' });
    expect(within(doneList).getByRole('button', { name: /concluída com fotos/ })).toBe(done);
    expect(within(doneList).queryByRole('button', { name: /chegou na triagem/ })).toBeNull();
    // O não lido é anunciado; o encerrado, não.
    expect(open).toHaveAccessibleName(
      /^Não lido\. Ocorrência AC-2026-000123: chegou na triagem\. há\s5\smin\.$/,
    );
    expect(done).toHaveAccessibleName(
      /^Ocorrência AC-2026-000125: atividade concluída com fotos\. há\s5\smin\. Ocorrência já concluída\.$/,
    );
    expect(screen.queryByText('Nenhum aviso pede ação.')).toBeNull();
  });

  it('o aviso usa o ícone da aba da fila para onde leva', async () => {
    notifications.mockResolvedValue(
      response([
        notification({ kind: 'work_order_completed', text: 'Aviso revisão', workOrderId }),
        notification({
          id: '66666666-6666-4666-8666-666666666666',
          kind: 'utility_pending_reminder',
          text: 'Aviso concessionária',
        }),
      ]),
    );
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
    const review = screen.getByRole('button', { name: /Aviso revisão/ });
    const utility = screen.getByRole('button', { name: /Aviso concessionária/ });
    expect(review.querySelector('svg')).toHaveClass('lucide-clipboard-check');
    expect(utility.querySelector('svg')).toHaveClass('lucide-building-2');
  });

  it('o Tab que sai da lista fecha o sino', async () => {
    notifications.mockResolvedValue(response([notification()]));
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
    const item = screen.getByRole('button', { name: /chegou na triagem/ });
    expect(item).toBeVisible();
    // Do botão do sino: "Marcar todos como lidos", o aviso e, depois, para fora.
    await userEvent.tab();
    await userEvent.tab();
    expect(item).toHaveFocus();
    await userEvent.tab();
    expect(screen.getByRole('button', { name: 'Depois do sino' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: /chegou na triagem/ })).toBeNull();
  });

  it('só com avisos encerrados, diz que nada pede ação', async () => {
    notifications.mockResolvedValue({
      items: [notification({ occurrenceStatus: 'completed' })],
      unreadCount: 0,
    });
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
    expect(screen.getByText('Nenhum aviso pede ação.')).toBeInTheDocument();
    expect(screen.getByRole('list', { name: 'Já encerradas' })).toBeInTheDocument();
  });

  it('o cancelamento do relato não repete que a ocorrência foi cancelada', async () => {
    notifications.mockResolvedValue({
      items: [
        notification({
          kind: 'request_cancelled',
          text: 'Relato AC-2026-000124: cancelado pelo cidadão',
          occurrenceStatus: 'cancelled',
        }),
      ],
      unreadCount: 0,
    });
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
    const item = screen.getByRole('button', { name: /cancelado pelo cidadão/ });
    expect(item).not.toHaveTextContent('Ocorrência já cancelada');
    expect(within(screen.getByRole('list', { name: 'Já encerradas' })).getByRole('button')).toBe(
      item,
    );
  });

  it('mark all as read clears the count', async () => {
    const item = notification();
    notifications.mockResolvedValueOnce(response([item]));
    notifications.mockResolvedValue(response([{ ...item, readAt: new Date().toISOString() }]));
    renderBell();
    const bell = await screen.findByRole('button', { name: /^Avisos/ });
    expect(await within(bell).findByText('1')).toBeInTheDocument();
    expect(bell).toHaveAccessibleName('Avisos, 1 não lido');
    await userEvent.click(bell);
    await userEvent.click(screen.getByRole('button', { name: 'Marcar todos como lidos' }));
    expect(readAll).toHaveBeenCalledWith(tenantId);
    await waitFor(() => expect(within(bell).queryByText('1')).not.toBeInTheDocument());
  });

  it('refetches every minute', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    notifications.mockResolvedValue(response([]));
    renderBell();
    await waitFor(() => expect(notifications).toHaveBeenCalledTimes(1));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    await waitFor(() => expect(notifications).toHaveBeenCalledTimes(2));
  });

  it('hidden in support mode', () => {
    notifications.mockResolvedValue(response([]));
    renderBell({ tenantId, displayName: 'Prefeitura de Santos' });
    expect(screen.queryByRole('button', { name: /^Avisos/ })).not.toBeInTheDocument();
    expect(notifications).not.toHaveBeenCalled();
  });

  it('empty list shows the empty text', async () => {
    notifications.mockResolvedValue(response([]));
    renderBell();
    await userEvent.click(await screen.findByRole('button', { name: /^Avisos/ }));
    expect(await screen.findByText('Nenhum aviso por enquanto.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Marcar todos como lidos' })).toBeNull();
  });
});
