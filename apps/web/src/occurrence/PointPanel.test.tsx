import { ApiError } from '@alocidadao/api-client';
import type { FieldReportView, OccurrenceDetail, PanelContext } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { MemoryRouter } from 'react-router';
import { PointPanel } from './PointPanel';
import { UNDO_WINDOW_MS } from './use-occurrence-actions';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({
  api: {
    panelOccurrence: vi.fn(),
    panelMerge: vi.fn(),
    panelDismissSuggestion: vi.fn(),
    panelSplit: vi.fn(),
    panelReject: vi.fn(),
    panelTeams: vi.fn(),
    panelReassign: vi.fn(),
    panelReschedule: vi.fn(),
    panelDismissFieldReport: vi.fn(),
  },
}));

const panelOccurrence = vi.mocked(api.panelOccurrence);
const panelMerge = vi.mocked(api.panelMerge);
const panelDismissSuggestion = vi.mocked(api.panelDismissSuggestion);
const panelSplit = vi.mocked(api.panelSplit);
const panelReject = vi.mocked(api.panelReject);
const panelTeams = vi.mocked(api.panelTeams);
const panelReassign = vi.mocked(api.panelReassign);
const panelReschedule = vi.mocked(api.panelReschedule);
const panelDismissFieldReport = vi.mocked(api.panelDismissFieldReport);
const teamA = '77777777-7777-4777-8777-777777777777';
const teamB = '88888888-8888-4888-8888-888888888888';
const workOrderId = '55555555-5555-4555-8555-555555555555';

/** Clica em `Trazer os relatos da … para cá` e deixa passar o tempo de desfazer (a junção vai para a API). */
async function mergeAndWait(user: ReturnType<typeof userEvent.setup>) {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  await user.click(
    await screen.findByRole('button', { name: 'Trazer os relatos da 2026-000140 para cá' }),
  );
  await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
}

afterEach(() => {
  vi.useRealTimers();
});

const hoursAgo = (h: number) => new Date(Date.now() - h * 3_600_000).toISOString();
const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const occurrenceId = '11111111-1111-4111-8111-111111111111';
const otherId = '22222222-2222-4222-8222-222222222222';
const requestIds = [1, 2, 3, 4, 5, 6].map((n) => `aaaaaaa${n}-aaaa-4aaa-8aaa-aaaaaaaaaaaa`);

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura de São Paulo', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

function detail(overrides: Partial<OccurrenceDetail> = {}): OccurrenceDetail {
  return {
    publication: null,
    id: occurrenceId,
    status: 'triage',
    statusSince: new Date(Date.now() - 2 * 86_400_000 - 60_000).toISOString(),
    category: {
      id: '33333333-3333-4333-8333-333333333333',
      name: 'Buraco na via',
      icon: 'construction',
      iconGroup: 'infrastructure',
      clusterRadiusM: 15,
      defaultDeadlineDays: 5,
      departmentId: '44444444-4444-4444-8444-444444444444',
      departmentName: 'Obras',
    },
    address: 'Rua das Flores, 120 — Centro',
    location: { lat: -23.55, lng: -46.63 },
    requestCount: 6,
    requests: requestIds.map((id, index) => ({
      id,
      protocol: `2026-00012${index + 3}`,
      description:
        index === 0
          ? 'Buraco grande perto da faixa de pedestres'
          : index === 1
            ? 'Já tem carro batendo a roda aqui'
            : index === 2
              ? null
              : `Relato ${index + 1}`,
      createdAt: '2026-10-20T15:00:00.000Z',
      distanceM: index === 0 ? 0.4 : index * 6,
      photoUrl: null,
      problem: null,
      answers: [],
      anonymous: false,
      hasRisk: false,
    })),
    cancelledRequests: [],
    fieldReports: [],
    suggestions: [
      {
        occurrenceId: otherId,
        protocol: '2026-000140',
        categoryName: 'Buraco na via',
        description: 'Buraco na esquina com a Rua Ipê',
        distanceM: 22.2,
        requestCount: 1,
        hasActiveWorkOrder: false,
        suggestedStays: false,
      },
    ],
    activeWorkOrder: null,
    ...overrides,
  };
}

function renderPanel(
  props: {
    onAssign?: () => void;
    onChanged?: () => void;
    onExpand?: (protocol: string) => void;
    dueAt?: string | null;
  } = {},
) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const onAssign = props.onAssign ?? vi.fn();
  const onChanged = props.onChanged ?? vi.fn();
  const onClose = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <PanelValueContext.Provider value={{ tenantId, context, counts: undefined, support: null }}>
          <MemoryRouter>
            <ToastProvider>
              <PointPanel
                occurrenceId={occurrenceId}
                dueAt={props.dueAt}
                onClose={onClose}
                onAssign={onAssign}
                onChanged={onChanged}
                onExpand={props.onExpand}
              />
            </ToastProvider>
          </MemoryRouter>
        </PanelValueContext.Provider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { onAssign, onChanged, onClose, user: userEvent.setup() };
}

beforeEach(() => {
  vi.resetAllMocks();
  panelOccurrence.mockResolvedValue(detail());
});

describe('point panel', () => {
  it('a prévia leva à tela cheia pelo protocolo do primeiro relato (#47)', async () => {
    const onExpand = vi.fn();
    const { user } = renderPanel({ onExpand });
    await user.click(await screen.findByRole('button', { name: 'Abrir em tela cheia' }));
    expect(onExpand).toHaveBeenCalledWith('2026-000123');
  });

  it('sem onExpand (a própria tela cheia), não há o botão de expandir', async () => {
    renderPanel();
    await screen.findByRole('heading', { name: 'Buraco na via' });
    expect(screen.queryByRole('button', { name: 'Abrir em tela cheia' })).toBeNull();
  });

  it('point panel shows two reports and expands the rest', async () => {
    const { user } = renderPanel();
    expect(await screen.findByRole('heading', { name: 'Buraco na via' })).toBeInTheDocument();
    expect(screen.getByText('Rua das Flores, 120 — Centro')).toBeInTheDocument();
    // O status vai sem tempo: o único relógio é o prazo.
    expect(screen.getByText('Na triagem')).toBeInTheDocument();
    expect(screen.getByText('6 relatos')).toBeInTheDocument();
    // O raio de juntar vai na ajuda dos relatos (no cabeçalho, como selo, parecia status).
    expect(screen.queryByText('Junta até 15 m')).toBeNull();
    expect(
      screen.getByText(/^Relatos da mesma atividade a até 15 m são sugeridos/),
    ).toBeInTheDocument();
    expect(screen.getByText('Buraco grande perto da faixa de pedestres')).toBeInTheDocument();
    expect(
      screen.getByText(metaText('2026-000123 · 20 out · no ponto da ocorrência')),
    ).toBeInTheDocument();
    expect(screen.getByText(metaText('2026-000124 · 20 out · a 6 m do ponto'))).toBeInTheDocument();
    expect(
      screen.queryByText(metaText('2026-000125 · 20 out · a 12 m do ponto')),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Ver os outros 4 relatos' }));
    expect(
      screen.getByText(metaText('2026-000125 · 20 out · a 12 m do ponto')),
    ).toBeInTheDocument();
    expect(screen.getByText('Sem observação')).toBeInTheDocument();
    expect(screen.getAllByRole('checkbox')).toHaveLength(6);
    for (const box of screen.getAllByRole('checkbox')) expect(box).toBeChecked();
    expect(screen.queryByRole('button', { name: /Ver os outros/ })).not.toBeInTheDocument();
  });

  describe('respostas da abertura (#11)', () => {
    const pista = { label: 'O buraco está no meio da pista?', type: 'yes_no' as const };
    const sinal = { label: 'Tem sinalização?', type: 'yes_no' as const };

    it('mostra as respostas de cada relato, destaca a de risco e põe o selo "Risco"', async () => {
      const base = detail();
      panelOccurrence.mockResolvedValue({
        ...base,
        requests: [
          {
            ...base.requests[0]!,
            hasRisk: true,
            problem: { name: 'Tapa-buraco', other: false },
            answers: [
              { ...pista, display: 'Sim', risk: true },
              { ...sinal, display: 'Não', risk: false },
            ],
          },
          { ...base.requests[1]!, answers: [] },
        ],
      });
      renderPanel();
      expect(await screen.findByText('Risco')).toBeInTheDocument();
      expect(screen.getByText('Tapa-buraco')).toBeInTheDocument();
      const risky = screen.getByText(pista.label).closest('div') as HTMLElement;
      expect(within(risky).getByText(/Sim/)).toBeInTheDocument();
      expect(within(risky).getByText('· indica risco')).toBeInTheDocument();
      const calm = screen.getByText(sinal.label).closest('div') as HTMLElement;
      expect(within(calm).getByText('Não')).toBeInTheDocument();
      expect(within(calm).queryByText(/indica risco/)).toBeNull();
      // O segundo relato veio de antes do catálogo, sem problema nem respostas.
      expect(screen.queryByText('Sem respostas')).toBeNull();
    });

    it('"Não" na pergunta de risco não põe o selo', async () => {
      const base = detail();
      panelOccurrence.mockResolvedValue({
        ...base,
        requests: [{ ...base.requests[0]!, answers: [{ ...pista, display: 'Não', risk: false }] }],
      });
      renderPanel();
      expect(await screen.findByText(pista.label)).toBeInTheDocument();
      expect(screen.queryByText('Risco')).toBeNull();
    });

    it('o risco só do problema também põe o selo', async () => {
      const base = detail();
      panelOccurrence.mockResolvedValue({
        ...base,
        requests: [
          {
            ...base.requests[0]!,
            hasRisk: true,
            problem: { name: 'Árvore caída', other: false },
          },
        ],
      });
      renderPanel();
      expect(await screen.findByText('Árvore caída')).toBeInTheDocument();
      expect(screen.getByText('Risco')).toBeInTheDocument();
    });

    it('mostra cada tipo de campo do formulário e o "Outro" do problema', async () => {
      const base = detail();
      panelOccurrence.mockResolvedValue({
        ...base,
        requests: [
          {
            ...base.requests[0]!,
            problem: { name: 'Descreva o problema', other: true },
            answers: [
              {
                label: 'Ponto de referência',
                type: 'text',
                display: 'Perto da escola',
                risk: false,
              },
              { label: 'Tamanho', type: 'number', display: '2,5 m', risk: false },
              { label: 'Onde', type: 'select', display: 'Calçada', risk: false },
              { label: 'Confirmo que vi', type: 'checkbox', display: 'Confirmado', risk: false },
            ],
          },
        ],
      });
      renderPanel();
      for (const text of ['Perto da escola', '2,5 m', 'Calçada', 'Confirmado']) {
        expect(await screen.findByText(text)).toBeInTheDocument();
      }
      expect(screen.getByText(/Descreva o problema/)).toBeInTheDocument();
    });

    it('relato anônimo diz "Cidadão anônimo" na linha de apoio', async () => {
      const base = detail();
      panelOccurrence.mockResolvedValue({
        ...base,
        requests: [{ ...base.requests[0]!, anonymous: true }, base.requests[1]!],
      });
      renderPanel();
      expect(await screen.findByText(/· Cidadão anônimo$/)).toBeInTheDocument();
      expect(screen.getAllByText(/Cidadão anônimo/)).toHaveLength(1);
    });

    it('relato sem problema nem respostas não mostra "Sem respostas"', async () => {
      renderPanel();
      expect(await screen.findByRole('heading', { name: 'Buraco na via' })).toBeInTheDocument();
      expect(screen.queryByText('Sem respostas')).toBeNull();
    });
  });

  it('concluída: mostra o que quem relatou recebeu (texto, data, equipe e fotos)', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'completed',
        publication: {
          publicNote: 'Buraco tapado pela equipe.',
          publishedAt: '2026-11-02T15:00:00.000Z',
          teamName: 'Equipe Obras – Centro',
          photoUrls: ['https://storage.test/foto-1.jpg'],
        },
      }),
    );
    renderPanel();
    const card = (
      await screen.findByRole('heading', { name: 'O que quem relatou recebeu' })
    ).closest('section') as HTMLElement;
    expect(within(card).getByText('Buraco tapado pela equipe.')).toBeInTheDocument();
    expect(within(card).getByText(/^Publicado em .* · Equipe Obras – Centro$/)).toBeInTheDocument();
    expect(within(card).getByRole('link', { name: 'Foto publicada 1' })).toBeInTheDocument();
  });

  it('shows the deadline tag only when there is a dueAt', async () => {
    renderPanel({ dueAt: new Date(Date.now() - 2 * 86_400_000).toISOString() });
    expect(await screen.findByText(/^Atrasada há \d+ dias?$|^Atrasada hoje$/)).toBeInTheDocument();
  });

  it.each([
    [-1, 'subtle'],
    // Atraso leve (até 7 dias): etiqueta neutra, só o relógio avisa.
    [3, 'subtle'],
    // Atraso grave: âmbar.
    [10, 'warning'],
  ] as const)('deadline tag tone follows the late band (%s days late)', async (late, tone) => {
    renderPanel({ dueAt: new Date(Date.now() - late * 86_400_000).toISOString() });
    const tag = (await screen.findByText(/^(Vence|Atrasada)/)).closest('span');
    expect(tag?.className).toContain(tone);
  });

  it('an occurrence whose reports were all cancelled shows them, not an empty list', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'cancelled',
        requestCount: 0,
        requests: [],
        cancelledRequests: [
          {
            protocol: '2026-000020',
            description: 'Buraco na pista',
            createdAt: '2026-11-04T12:00:00.000Z',
            cancelledAt: '2026-11-05T12:00:00.000Z',
          },
        ],
      }),
    );
    renderPanel();
    expect(
      await screen.findByText(
        'Nenhum relato ativo: os cidadãos cancelaram os relatos desta ocorrência.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Cancelados pelo cidadão' })).toBeInTheDocument();
    expect(screen.getByText('Buraco na pista')).toBeInTheDocument();
    expect(
      screen.getByText(metaText(/2026-000020 · aberto em 4 nov · cancelado em 5 nov/)),
    ).toBeInTheDocument();
  });

  it('with one report there is nothing to separate: no checkbox and no help', async () => {
    const base = detail();
    panelOccurrence.mockResolvedValue(
      detail({ requestCount: 1, requests: base.requests.slice(0, 1) }),
    );
    renderPanel();
    await screen.findByRole('heading', { name: 'Relatos desta ocorrência' });
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
    expect(screen.queryByText(/Desmarque o relato/)).not.toBeInTheDocument();
  });

  it('with several reports, explains the checkboxes', async () => {
    renderPanel();
    expect(
      await screen.findByText(
        /Todos entram juntos\. Desmarque o relato que for outro problema para separá-lo\.$/,
      ),
    ).toBeInTheDocument();
  });

  it('shows ver mais 1 relato with three reports', async () => {
    const base = detail();
    panelOccurrence.mockResolvedValue(
      detail({ requestCount: 3, requests: base.requests.slice(0, 3) }),
    );
    renderPanel();
    expect(await screen.findByRole('button', { name: 'Ver mais 1 relato' })).toBeInTheDocument();
  });

  it('unchecking a report disables assign with the hint and enables split', async () => {
    const onAssign = vi.fn();
    // Sem relato parecido: aqui só o bloqueio por relato desmarcado (#50 tem o seu teste).
    panelOccurrence.mockResolvedValue(detail({ suggestions: [] }));
    const { user } = renderPanel({ onAssign });
    const assign = await screen.findByRole('button', { name: 'Atribuir a uma equipe' });
    // Sem relato desmarcado, "Separar" nem aparece.
    expect(screen.queryByRole('button', { name: 'Separar desmarcados' })).not.toBeInTheDocument();
    expect(assign).toBeEnabled();

    await user.click(assign);
    expect(onAssign).toHaveBeenCalledWith(expect.objectContaining({ id: occurrenceId }));

    await user.click(screen.getByRole('checkbox', { name: 'Relato 2026-000124' }));
    expect(assign).toBeDisabled();
    expect(
      screen.getByText('Separe os relatos desmarcados antes de atribuir.'),
    ).toBeInTheDocument();
    const split = screen.getByRole('button', { name: 'Separar desmarcados' });
    expect(split).toBeEnabled();

    // Todos desmarcados: separar não faz sentido.
    await user.click(screen.getByRole('button', { name: 'Ver os outros 4 relatos' }));
    for (const box of screen.getAllByRole('checkbox')) {
      if ((box as HTMLInputElement).checked) await user.click(box);
    }
    expect(split).toBeDisabled();
  });

  it('merge suggestion calls merge and shows the notice', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    panelMerge.mockResolvedValue({ survivorId: otherId });
    const onChanged = vi.fn();
    const { user } = renderPanel({ onChanged });
    expect(await screen.findByText('1 relato parecido a 22 m')).toBeInTheDocument();
    expect(
      screen.getByText(metaText('2026-000140 · Buraco na via · "Buraco na esquina com a Rua Ipê"')),
    ).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Trazer os relatos da 2026-000140 para cá' }),
    );
    // Antes do fim do tempo de desfazer, nada vai para a API.
    expect(screen.getByRole('status')).toHaveTextContent('Juntando os relatos a esta ocorrência.');
    expect(panelMerge).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(panelMerge).toHaveBeenCalledWith(tenantId, occurrenceId, {
      otherOccurrenceId: otherId,
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Relatos juntados a esta ocorrência.',
    );
    expect(onChanged).toHaveBeenCalledWith({ kind: 'merge', survivorId: otherId });
  });

  it('merge button says the reports go to the suggested one when it already has an activity', async () => {
    const base = detail();
    panelOccurrence.mockResolvedValue(
      detail({
        suggestions: base.suggestions.map((s) => ({
          ...s,
          hasActiveWorkOrder: true,
          suggestedStays: true,
        })),
      }),
    );
    renderPanel();
    // A que tem atividade é a que fica: o botão diz que os relatos vão para lá.
    expect(
      await screen.findByRole('button', { name: 'Levar os relatos para a 2026-000140' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /para cá/ })).not.toBeInTheDocument();
  });

  it('merge button follows the API when the suggested one stays without an activity (#14)', async () => {
    const base = detail();
    panelOccurrence.mockResolvedValue(
      detail({
        suggestions: base.suggestions.map((s) => ({ ...s, suggestedStays: true })),
      }),
    );
    renderPanel();
    expect(
      await screen.findByRole('button', { name: 'Levar os relatos para a 2026-000140' }),
    ).toBeInTheDocument();
  });

  it('undo during the merge window keeps everything as it was', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const onChanged = vi.fn();
    const { user } = renderPanel({ onChanged });
    await user.click(
      await screen.findByRole('button', { name: 'Trazer os relatos da 2026-000140 para cá' }),
    );
    expect(screen.getByRole('button', { name: 'Recusar' })).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(screen.getByRole('status')).toHaveTextContent('Junção desfeita. Nada mudou.');
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(panelMerge).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
    expect(
      screen.getByRole('button', { name: 'Trazer os relatos da 2026-000140 para cá' }),
    ).toBeEnabled();
  });

  it('dismissing a suggestion removes the card', async () => {
    panelDismissSuggestion.mockResolvedValue(undefined);
    panelOccurrence.mockResolvedValueOnce(detail()).mockResolvedValue(detail({ suggestions: [] }));
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'É outro problema' }));
    expect(panelDismissSuggestion).toHaveBeenCalledWith(tenantId, occurrenceId, {
      otherOccurrenceId: otherId,
    });
    await vi.waitFor(() =>
      expect(screen.queryByText('1 relato parecido a 22 m')).not.toBeInTheDocument(),
    );
  });

  it('split confirms with the count and shows the notice', async () => {
    panelSplit.mockResolvedValue({ newOccurrenceId: otherId });
    const { user } = renderPanel();
    await user.click(await screen.findByRole('checkbox', { name: 'Relato 2026-000124' }));
    await user.click(screen.getByRole('button', { name: 'Separar desmarcados' }));
    const dialog = screen.getByRole('dialog', { name: 'Separar 1 relato?' });
    expect(
      within(dialog).getByText('Eles viram uma nova ocorrência em triagem, no mesmo lugar.'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Separar' }));
    // Vão para a nova ocorrência os relatos desmarcados.
    expect(panelSplit).toHaveBeenCalledWith(tenantId, occurrenceId, {
      requestIds: [requestIds[1]],
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      '1 relato separado em uma nova ocorrência.',
    );
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('split title pluralizes', async () => {
    const { user } = renderPanel();
    await user.click(await screen.findByRole('checkbox', { name: 'Relato 2026-000123' }));
    await user.click(screen.getByRole('checkbox', { name: 'Relato 2026-000124' }));
    await user.click(screen.getByRole('button', { name: 'Separar desmarcados' }));
    expect(screen.getByRole('dialog', { name: 'Separar 2 relatos?' })).toBeInTheDocument();
  });

  it('reject requires 10 characters and shows the citizens count', async () => {
    panelReject.mockResolvedValue(undefined);
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('dialog', { name: 'Recusar ocorrência' });
    expect(
      within(dialog).getByText(
        metaText('Buraco na via · Rua das Flores, 120 — Centro · 6 relatos'),
      ),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Os 6 cidadãos que relataram recebem este texto.'),
    ).toBeInTheDocument();
    // Desativado, o rodapé diz o que falta; pronto, o efeito.
    // Só vazio, o aviso é o próximo passo (cinza); curto demais, vira âmbar.
    expect(within(dialog).getByText('Escreva o motivo para quem relatou.').className).toMatch(
      /quiet/,
    );
    const field = within(dialog).getByLabelText(/Motivo para quem relatou/);
    expect(field).toHaveFocus();
    const confirm = within(dialog).getByRole('button', { name: 'Recusar e avisar' });
    await user.type(field, '  curto   ');
    expect(confirm).toBeDisabled();
    expect(
      within(dialog).getByText('Escreva pelo menos 10 caracteres no motivo.').className,
    ).not.toMatch(/quiet/);
    await user.clear(field);
    await user.type(field, 'Não é da prefeitura');
    expect(confirm).toBeEnabled();
    expect(
      within(dialog).getByText(
        'A ocorrência sai das filas e os cidadãos veem "Recusada". Não dá para desfazer.',
      ),
    ).toBeInTheDocument();
    await user.click(confirm);
    expect(panelReject).toHaveBeenCalledWith(tenantId, occurrenceId, {
      reason: 'Não é da prefeitura',
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Ocorrência recusada.');
  });

  it('reject with one report speaks of one citizen', async () => {
    const base = detail();
    panelOccurrence.mockResolvedValue(
      detail({ requestCount: 1, requests: base.requests.slice(0, 1), address: null }),
    );
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(metaText('Buraco na via · 1 relato'))).toBeInTheDocument();
    expect(
      within(dialog).getByText('O cidadão que relatou recebe este texto.'),
    ).toBeInTheDocument();
  });

  it('impeded occurrence sends the decision to the Impedimentos tab', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: '55555555-5555-4555-8555-555555555555',
          status: 'impeded',
          teamId: teamA,
          teamName: 'Equipe Tapa-buraco Centro',
          dueAt: null,
          statusSince: hoursAgo(50),
          impedimentReason: 'missing_material',
          managerInstructions: null,
          statusNote: null,
        },
      }),
    );
    renderPanel();
    // Equipe e situação ficam no cartão "Atividade", não repetidas no rodapé.
    const activity = await screen.findByRole('region', { name: 'Atividade da equipe' });
    expect(within(activity).getByText('Equipe Tapa-buraco Centro')).toBeInTheDocument();
    expect(within(activity).getByText('Impedida')).toBeInTheDocument();
    // A atividade vem antes dos relatos: é o que está acontecendo.
    const reports = screen.getByRole('heading', { name: 'Relatos desta ocorrência' });
    expect(
      activity.compareDocumentPosition(reports) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    expect(
      screen.queryByText('Equipe Tapa-buraco Centro registrou um impedimento'),
    ).not.toBeInTheDocument();
    // O motivo e a espera aparecem antes de abrir a decisão.
    expect(screen.getByText(/· impedida há 2 dias/)).toBeInTheDocument();
    expect(screen.getByText(/Falta material/)).toBeInTheDocument();
    // Uma interface só para a decisão: a gaveta não repete os botões, leva à aba.
    expect(screen.getByRole('button', { name: 'Decidir o próximo passo' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recusar' })).not.toBeInTheDocument();
  });

  it('awaiting review: the drawer leads to the review screen instead of deciding here', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: '66666666-6666-4666-8666-666666666666',
          status: 'awaiting_review',
          teamId: teamA,
          teamName: 'Equipe Tapa-buraco Centro',
          dueAt: null,
          statusSince: hoursAgo(50),
          impedimentReason: null,
          managerInstructions: null,
          statusNote: null,
        },
      }),
    );
    renderPanel();
    // Equipe e situação ficam no cartão "Atividade", não repetidas no rodapé.
    const activity = await screen.findByRole('region', { name: 'Atividade da equipe' });
    expect(within(activity).getByText('Equipe Tapa-buraco Centro')).toBeInTheDocument();
    expect(within(activity).getByText('Aguardando revisão')).toBeInTheDocument();
    expect(
      screen.queryByText('Equipe Tapa-buraco Centro concluiu o serviço'),
    ).not.toBeInTheDocument();
    // Publicar e devolver ficam na Revisão (fotos, texto e aviso de "sem foto"): sem atalho.
    expect(screen.getByRole('button', { name: 'Revisar o serviço' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Publicar/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Pedir ajuste/ })).not.toBeInTheDocument();
  });

  it('assigned work order can be reassigned from the drawer, excluding the current team', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: workOrderId,
          status: 'assigned',
          teamId: teamA,
          teamName: 'Equipe Tapa-buraco Centro',
          dueAt: '2099-10-24T02:59:59.000Z',
          statusSince: hoursAgo(50),
          impedimentReason: null,
          managerInstructions: null,
          statusNote: null,
        },
      }),
    );
    panelTeams.mockResolvedValue({
      departmentName: 'Obras',
      defaultDueDate: '2099-11-01',
      suggestedTeamId: teamA,
      items: [
        {
          id: teamA,
          name: 'Equipe Tapa-buraco Centro',
          activeAgentCount: 2,
          openWorkOrderCount: 3,
          baseDistanceM: 100,
        },
        {
          id: teamB,
          name: 'Equipe Norte',
          activeAgentCount: 1,
          openWorkOrderCount: 0,
          baseDistanceM: 900,
        },
      ],
    });
    panelReassign.mockResolvedValue({ workOrderId, status: 'assigned' });
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Reatribuir' }));
    const dialog = screen.getByRole('dialog', { name: 'Reatribuir a outra equipe' });
    // A equipe atual não é opção; a outra vem marcada.
    expect(await within(dialog).findByRole('radio', { name: /Equipe Norte/ })).toBeChecked();
    expect(
      within(dialog).queryByRole('radio', { name: /Tapa-buraco Centro/ }),
    ).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Reatribuir' }));
    expect(panelReassign).toHaveBeenCalledWith(tenantId, workOrderId, {
      teamId: teamB,
      dueDate: '2099-11-01',
      instructions: null,
      expectedStatus: 'assigned',
    });
    expect(await screen.findByText('Reatribuída à Equipe Norte.')).toBeInTheDocument();
  });

  it('rework requested: change the due date without changing the team', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: workOrderId,
          status: 'rework_requested',
          teamId: teamA,
          teamName: 'Equipe Tapa-buraco Centro',
          dueAt: '2099-10-24T02:59:59.000Z',
          statusSince: hoursAgo(50),
          impedimentReason: null,
          managerInstructions: null,
          statusNote: null,
        },
      }),
    );
    panelReschedule.mockResolvedValue({ workOrderId, status: 'rework_requested' });
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Mudar prazo' }));
    const dialog = screen.getByRole('dialog', { name: 'Mudar prazo' });
    const confirm = within(dialog).getByRole('button', { name: 'Mudar prazo' });
    // Começa no prazo atual: igual não é mudança. O que falta fica sob o campo (ligado a ele e
    // ao botão); o rodapé diz o efeito desde a abertura.
    expect(confirm).toBeDisabled();
    const field = within(dialog).getByLabelText('Novo prazo combinado');
    expect(confirm).toHaveAccessibleDescription('Escolha uma data diferente do prazo combinado.');
    expect(field).toHaveAccessibleDescription('Escolha uma data diferente do prazo combinado.');
    expect(
      within(dialog).getByText(
        'A Equipe Tapa-buraco Centro continua com a atividade e vê o novo prazo combinado.',
      ),
    ).toBeInTheDocument();
    await user.clear(field);
    await user.type(field, '30/10/2099');
    await user.click(confirm);
    expect(panelReschedule).toHaveBeenCalledWith(tenantId, workOrderId, {
      dueDate: '2099-10-30',
      expectedStatus: 'rework_requested',
    });
    expect(await screen.findByText('Prazo mudado para 30 out 2099.')).toBeInTheDocument();
  });

  it('overdue: change the due date starts at today plus the step deadline, not today', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: workOrderId,
          status: 'assigned',
          teamId: teamA,
          teamName: 'Equipe Tapa-buraco Centro',
          dueAt: new Date(Date.now() - 3 * 86_400_000).toISOString(),
          statusSince: hoursAgo(50),
          impedimentReason: null,
          managerInstructions: null,
          statusNote: null,
        },
      }),
    );
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Mudar prazo' }));
    const dialog = screen.getByRole('dialog', { name: 'Mudar prazo' });
    // Sem fluxo carregado, vale o prazo da categoria (5 dias), contado de hoje.
    expect(within(dialog).getByText('(5 dias)')).toBeInTheDocument();
    expect(
      within(dialog).getByText('Sugerido pelo prazo da etapa, contado a partir de hoje.'),
    ).toBeInTheDocument();
    // Trocada a data, deixa de ser a sugerida e a ajuda sai, como nos outros diálogos de prazo.
    fireEvent.change(within(dialog).getByLabelText('Novo prazo combinado'), {
      target: { value: '01/02/2099' },
    });
    expect(
      within(dialog).queryByText('Sugerido pelo prazo da etapa, contado a partir de hoje.'),
    ).not.toBeInTheDocument();
  });

  it('in-progress occurrence shows the team line and only reject', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        status: 'in_progress',
        activeWorkOrder: {
          id: '55555555-5555-4555-8555-555555555555',
          status: 'in_execution',
          teamId: teamA,
          teamName: 'Equipe Tapa-buraco Centro',
          dueAt: null,
          statusSince: hoursAgo(50),
          impedimentReason: null,
          managerInstructions: null,
          statusNote: null,
        },
      }),
    );
    renderPanel();
    // Equipe e situação ficam no cartão "Atividade", não repetidas no rodapé.
    const activity = await screen.findByRole('region', { name: 'Atividade da equipe' });
    expect(within(activity).getByText('Equipe Tapa-buraco Centro')).toBeInTheDocument();
    expect(within(activity).getByText('Em execução')).toBeInTheDocument();
    expect(
      screen.queryByText(metaText('Atribuída a Equipe Tapa-buraco Centro · Em execução')),
    ).not.toBeInTheDocument();
    expect(screen.getByText('Em atendimento')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Recusar' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Atribuir a uma equipe' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Separar desmarcados' })).not.toBeInTheDocument();
    expect(screen.queryByRole('checkbox')).not.toBeInTheDocument();
  });

  it('closed occurrence has no footer', async () => {
    panelOccurrence.mockResolvedValue(detail({ status: 'completed', suggestions: [] }));
    renderPanel();
    expect(await screen.findByText('Concluída')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Recusar' })).not.toBeInTheDocument();
  });

  it('409 occurrence_unavailable shows the notice and refetches', async () => {
    panelMerge.mockRejectedValue(new ApiError(409, { code: 'occurrence_unavailable' }));
    const { user } = renderPanel();
    await mergeAndWait(user);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Esta ocorrência mudou. Atualizamos o painel.',
    );
    await vi.waitFor(() => expect(panelOccurrence).toHaveBeenCalledTimes(2));
  });

  it('both_have_work_orders shows its message', async () => {
    panelMerge.mockRejectedValue(new ApiError(409, { code: 'both_have_work_orders' }));
    const { user } = renderPanel();
    await mergeAndWait(user);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'As duas ocorrências têm atividade em andamento. Cancele uma antes de juntar.',
    );
  });

  it('unexpected error says what was not done and keeps the reject dialog', async () => {
    panelReject.mockRejectedValue(new ApiError(500, { code: 'internal' }));
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('dialog');
    await user.type(within(dialog).getByLabelText(/Motivo/), 'Fora da área do município');
    await user.click(within(dialog).getByRole('button', { name: 'Recusar e avisar' }));
    expect(await screen.findByRole('status')).toHaveTextContent(
      'A ocorrência não foi recusada. Tente de novo.',
    );
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('404 occurrence_not_found on first load closes the panel with the out-of-reach notice (A330)', async () => {
    panelOccurrence.mockRejectedValue(new ApiError(404, { code: 'occurrence_not_found' }));
    const { onClose } = renderPanel();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Esta ocorrência não está no seu alcance: pode ter sido juntada a outra ou passado para outra secretaria.',
    );
    expect(onClose).toHaveBeenCalledTimes(1);
    expect(screen.queryByText('Não foi possível concluir. Tente de novo.')).not.toBeInTheDocument();
  });

  it('other load errors keep the generic message and offer to try again', async () => {
    panelOccurrence
      .mockRejectedValueOnce(new ApiError(500, { code: 'internal' }))
      .mockResolvedValue(detail());
    const { onClose } = renderPanel();
    expect(
      await screen.findByText('Não foi possível concluir. Tente de novo.'),
    ).toBeInTheDocument();
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByRole('heading', { level: 2 })).toBeInTheDocument();
  });

  it('occurrence merged by someone else closes the panel after the stale action', async () => {
    const notFound = new ApiError(404, { code: 'occurrence_not_found' });
    panelOccurrence.mockResolvedValueOnce(detail()).mockRejectedValue(notFound);
    panelMerge.mockRejectedValue(notFound);
    const { onClose, user } = renderPanel();
    await mergeAndWait(user);
    await vi.waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Esta ocorrência mudou. Atualizamos o painel.',
    );
  });
});

describe('registro de campo na gaveta (#22)', () => {
  const reportA = {
    id: '9a9a9a9a-0000-4000-8000-00000000000a',
    workOrderId,
    action: 'complete' as const,
    note: 'Tapado com massa fria',
    impedimentReason: null,
    occurredAt: '2026-12-14T12:00:00Z',
    receivedAt: '2026-12-14T21:00:00Z',
    fieldTimeAdjusted: false,
    agentName: 'Ana Souza',
    teamName: 'Equipe Asfalto',
    workOrderStatus: 'cancelled' as const,
    photos: [
      {
        id: '9a9a9a9a-0000-4000-8000-0000000000f1',
        url: 'https://fotos/a.jpg',
        takenAt: '2026-12-14T12:00:00Z',
      },
    ],
  };
  const reportB = {
    ...reportA,
    id: '9a9a9a9a-0000-4000-8000-00000000000b',
    action: 'report_impediment' as const,
    note: 'Rua bloqueada',
    impedimentReason: 'inaccessible' as const,
    agentName: 'Bruno Lima',
    photos: [],
  };

  it('mostra o trabalho de campo: ação, agente, horas, status encontrado, observação e fotos', async () => {
    panelOccurrence.mockResolvedValue(detail({ fieldReports: [reportA, reportB] }));
    renderPanel();
    const block = await screen.findByRole('region', {
      name: 'Registro de campo depois de uma mudança',
    });
    const first = within(block).getByRole('article', { name: 'Concluiu a atividade' });
    expect(within(first).getByText('Ana Souza')).toBeInTheDocument();
    expect(within(first).getByText('Equipe Asfalto')).toBeInTheDocument();
    expect(within(first).getByText('14 dez, 09:00')).toBeInTheDocument();
    expect(within(first).getByText('14 dez, 18:00')).toBeInTheDocument();
    expect(within(first).getByText('Cancelada')).toBeInTheDocument();
    expect(within(first).getByText('Tapado com massa fria')).toBeInTheDocument();
    const photo = within(first).getByRole('link', {
      name: 'Foto 1 do registro, abre em nova aba',
    });
    expect(photo).toHaveAttribute('href', 'https://fotos/a.jpg');
    expect(within(block).getByText('Motivo: Local inacessível')).toBeInTheDocument();
  });

  it('hora do celular que não servia: o registro avisa que vale a chegada', async () => {
    panelOccurrence.mockResolvedValue(
      detail({
        fieldReports: [
          { ...reportA, occurredAt: reportA.receivedAt, fieldTimeAdjusted: true, photos: [] },
        ],
      }),
    );
    renderPanel();
    const block = await screen.findByRole('region', {
      name: 'Registro de campo depois de uma mudança',
    });
    expect(within(block).getAllByText('14 dez, 18:00')).toHaveLength(2);
    expect(within(block).getByText('hora ajustada')).toBeInTheDocument();
    expect(within(block).getByText(/A hora do celular não servia/)).toBeInTheDocument();
  });

  it('sem registros, o bloco não aparece', async () => {
    renderPanel();
    await screen.findByRole('heading', { name: 'Buraco na via' });
    expect(screen.queryByText('Registro de campo depois de uma mudança')).not.toBeInTheDocument();
  });

  /** A API de mentira: a ocorrência traz os registros que ainda não foram dispensados. */
  function serveReports(reports: FieldReportView[]) {
    const dismissed = new Set<string>();
    panelOccurrence.mockImplementation(async () =>
      detail({ fieldReports: reports.filter((report) => !dismissed.has(report.id)) }),
    );
    panelDismissFieldReport.mockImplementation(async (_tenant, id) => {
      dismissed.add(id);
      return { id, dismissedAt: hoursAgo(0) };
    });
  }

  it('dispensar: some da lista e o foco vai ao próximo registro; no último, ao título', async () => {
    serveReports([reportA, reportB]);
    const { user } = renderPanel();
    await user.click(
      await screen.findByRole('button', {
        name: 'Dispensar registro: Concluiu a atividade por Ana Souza',
      }),
    );
    const next = await screen.findByRole('heading', {
      name: 'Relatou impedimento',
    });
    await waitFor(() => expect(next).toHaveFocus());
    expect(panelDismissFieldReport).toHaveBeenCalledWith(tenantId, reportA.id);
    expect(screen.queryByText('Tapado com massa fria')).not.toBeInTheDocument();

    await user.click(
      screen.getByRole('button', {
        name: 'Dispensar registro: Relatou impedimento por Bruno Lima',
      }),
    );
    const title = screen.getByRole('heading', { name: 'Registro de campo depois de uma mudança' });
    await waitFor(() => expect(title).toHaveFocus());
    expect(screen.getByText('Todos os registros foram dispensados.')).toBeInTheDocument();
  });

  it('falha ao dispensar: o registro fica e o aviso diz para tentar de novo', async () => {
    panelOccurrence.mockResolvedValue(detail({ fieldReports: [reportA] }));
    panelDismissFieldReport.mockRejectedValue(new TypeError('Failed to fetch'));
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /^Dispensar registro/ }));
    expect(
      await screen.findByText(
        'O registro não foi dispensado. Confira sua internet e tente de novo.',
      ),
    ).toBeInTheDocument();
    expect(screen.getByText('Tapado com massa fria')).toBeInTheDocument();
  });

  it('fora do alcance (404): avisa, recarrega e o foco vai ao título do bloco', async () => {
    let gone = false;
    panelOccurrence.mockImplementation(async () => detail({ fieldReports: gone ? [] : [reportA] }));
    panelDismissFieldReport.mockImplementation(async () => {
      gone = true;
      throw new ApiError(404, { code: 'field_report_not_found' });
    });
    const { user } = renderPanel();
    await user.click(await screen.findByRole('button', { name: /^Dispensar registro/ }));
    expect(
      await screen.findByText(
        'Este registro não está mais ao seu alcance. A ocorrência foi atualizada.',
      ),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('Tapado com massa fria')).not.toBeInTheDocument(),
    );
    const title = screen.getByRole('heading', { name: 'Registro de campo depois de uma mudança' });
    await waitFor(() => expect(title).toHaveFocus());
  });

  it('falha ao dispensar: o foco continua no botão', async () => {
    panelOccurrence.mockResolvedValue(detail({ fieldReports: [reportA] }));
    panelDismissFieldReport.mockRejectedValue(new TypeError('Failed to fetch'));
    const { user } = renderPanel();
    const button = await screen.findByRole('button', { name: /^Dispensar registro/ });
    await user.click(button);
    await screen.findByText('O registro não foi dispensado. Confira sua internet e tente de novo.');
    expect(button).toHaveFocus();
    expect(button).not.toHaveAttribute('aria-disabled');
  });
});
