import { ApiError } from '@alocidadao/api-client';
import type { PanelContext, ReviewDetail, WorkQueueItem } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, useLocation } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { UNEXPECTED_ERROR_MESSAGE } from '../auth/login-errors';
import { createPanelSession } from '../session/panel-session';
import { SessionProvider } from '../session/SessionProvider';
import { PanelValueContext, panelCountsKey } from '../shell/use-panel';
import { ToastProvider } from '../ui/Toast';
import { ReviewPage } from './ReviewPage';
import { metaText } from '../test/meta-text';

vi.mock('../api', () => ({
  api: {
    panelReviews: vi.fn(),
    panelReview: vi.fn(),
    panelPublish: vi.fn(),
    panelRework: vi.fn(),
    panelReject: vi.fn(),
    panelCounts: vi.fn(),
  },
}));

const panelReviews = vi.mocked(api.panelReviews);
const panelReview = vi.mocked(api.panelReview);
const panelPublish = vi.mocked(api.panelPublish);
const panelCounts = vi.mocked(api.panelCounts);
const panelReject = vi.mocked(api.panelReject);

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const holeId = '11111111-1111-4111-8111-111111111111';
const treeId = '22222222-2222-4222-8222-222222222222';
const lostId = '33333333-3333-4333-8333-333333333333';
const photoA = 'aaaaaaa1-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const photoB = 'aaaaaaa2-aaaa-4aaa-8aaa-aaaaaaaaaaaa';

const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura', status: 'active', bounds: null },
  user: { id: '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b', name: 'Carlos Almeida' },
  role: 'manager',
  departments: [],
};

const hoursAgo = (hours: number) => new Date(Date.now() - hours * 3_600_000 - 60_000).toISOString();

const hole: WorkQueueItem = {
  workOrderId: holeId,
  occurrenceId: 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  protocol: '2026-000101',
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  address: 'Rua das Flores, 120',
  departmentName: 'Obras',
  teamName: 'Centro',
  statusSince: hoursAgo(30),
  openedAt: hoursAgo(30),
  // Prazo da etapa vencido há 2 dias.
  dueAt: hoursAgo(48),
  impedimentReason: null,
  hasRisk: false,
};
const tree: WorkQueueItem = {
  ...hole,
  workOrderId: treeId,
  occurrenceId: 'bbbbbbb2-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  categoryName: 'Poda de árvore',
  address: null,
  departmentName: 'Parques',
  teamName: 'Sul',
  statusSince: hoursAgo(3),
  openedAt: hoursAgo(3),
  dueAt: new Date(Date.now() + 30 * 3_600_000).toISOString(),
};

function detail(item: WorkQueueItem, extra: Partial<ReviewDetail> = {}): ReviewDetail {
  return {
    workOrderId: item.workOrderId,
    occurrenceId: item.occurrenceId,
    status: 'awaiting_review',
    categoryName: item.categoryName,
    icon: item.icon,
    iconGroup: item.iconGroup,
    categoryId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
    departmentName: item.departmentName,
    defaultDeadlineDays: 5,
    address: item.address,
    teamId: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
    teamName: item.teamName,
    agentName: 'João Pereira',
    eventAt: '2026-10-21T18:40:00.000Z',
    distanceM: 8,
    activeRequestCount: 6,
    managerInstructions: null,
    agentNote: 'tapei o buraco c asfalto frio',
    pendingPhotos: [
      { id: photoA, url: 'https://x/a.jpg' },
      { id: photoB, url: 'https://x/b.jpg' },
    ],
    citizenReports: [
      {
        protocol: '2026-000050',
        description: 'Buraco grande na faixa da direita, carros desviando.',
        createdAt: '2026-10-10T12:00:00.000Z',
        photoUrl: 'https://x/c.jpg',
        problem: null,
        answers: [],
        anonymous: false,
      },
      {
        protocol: '2026-000051',
        description: 'Mesmo buraco, agora maior.',
        createdAt: '2026-10-12T12:00:00.000Z',
        photoUrl: null,
        problem: null,
        answers: [],
        anonymous: false,
      },
    ],
    ...extra,
  };
}

function Location() {
  const location = useLocation();
  return <output data-testid="location">{`${location.pathname}${location.search}`}</output>;
}

/** Como o PanelLayout: os contadores vêm de uma consulta e mudam o valor do contexto. */
function PanelValue({ children }: { children: ReactNode }) {
  const counts = useQuery({
    queryKey: panelCountsKey(tenantId),
    queryFn: () => api.panelCounts(tenantId),
  });
  return (
    <PanelValueContext.Provider value={{ tenantId, context, counts: counts.data, support: null }}>
      {children}
    </PanelValueContext.Provider>
  );
}

function renderPage(path = '/revisao') {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const invalidate = vi.spyOn(queryClient, 'invalidateQueries');
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <PanelValue>
          <ToastProvider>
            <MemoryRouter initialEntries={[path]}>
              <ReviewPage />
              <Location />
            </MemoryRouter>
          </ToastProvider>
        </PanelValue>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return { user: userEvent.setup(), invalidate };
}

beforeEach(() => {
  vi.resetAllMocks();
  sessionStorage.clear();
  panelReviews.mockResolvedValue({ total: 2, items: [hole, tree] });
  panelReview.mockImplementation(async (_tenant, id) =>
    id === holeId ? detail(hole) : detail(tree, { distanceM: 250, agentNote: null }),
  );
  panelPublish.mockResolvedValue({ workOrderId: holeId, status: 'completed' });
  panelCounts.mockResolvedValue({
    triage: 0,
    awaitingReview: 2,
    impeded: 0,
    stationQueue: 0,
    utilityPending: 0,
  });
});

const publishButton = () => screen.getByRole('button', { name: 'Publicar para os cidadãos' });

/** Publica pela confirmação, que mostra a prévia antes de enviar (o texto começa vazio). */
async function publishAndConfirm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText('Texto para quem relatou'), 'Serviço concluído no local.');
  await user.click(publishButton());
  const dialog = screen.getByRole('dialog', { name: 'Publicar para os cidadãos?' });
  await user.click(within(dialog).getByRole('button', { name: 'Publicar agora' }));
}

describe('ReviewPage', () => {
  it('lê a ordem da URL na primeira carga e ignora um critério que a aba não tem (#49)', async () => {
    renderPage('/revisao?ordem=prazo&sentido=desc');
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    expect(panelReviews).toHaveBeenLastCalledWith(tenantId, { sort: 'due', order: 'desc' });
    expect(screen.getByText('Ordenar por: prazo mais distante')).toBeInTheDocument();
  });

  it('etapa não é critério da Revisão: volta para a abertura mais recente (#49)', async () => {
    renderPage('/revisao?ordem=etapa');
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    expect(panelReviews).toHaveBeenLastCalledWith(tenantId, { sort: 'opened', order: 'desc' });
    expect(screen.getByText('Ordenar por: abertura mais recente')).toBeInTheDocument();
  });

  it('mostra a abertura no cartão e ordena por "Ordenar por", na URL e na API (#49)', async () => {
    const { user } = renderPage();
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    expect(panelReviews).toHaveBeenLastCalledWith(tenantId, { sort: 'opened', order: 'desc' });
    expect(screen.getAllByText(/ · há 3 h$/).length).toBeGreaterThan(0);
    await user.selectOptions(screen.getByLabelText('Ordenar por'), 'due-asc');
    await waitFor(() =>
      expect(panelReviews).toHaveBeenLastCalledWith(tenantId, { sort: 'due', order: 'asc' }),
    );
    expect(screen.getByTestId('location')).toHaveTextContent('ordem=prazo');
    expect(screen.getByText('Ordenar por: prazo mais próximo')).toBeInTheDocument();
    expect(screen.getByText('Ordenado por prazo, mais próximos primeiro')).toHaveAttribute(
      'role',
      'status',
    );
  });

  it('risco (#11): o cartão leva o selo e o relato mostra a resposta que indica risco', async () => {
    panelReviews.mockResolvedValue({ total: 2, items: [{ ...hole, hasRisk: true }, tree] });
    panelReview.mockResolvedValue(
      detail(hole, {
        citizenReports: [
          {
            protocol: '2026-000050',
            description: 'Buraco grande na faixa da direita.',
            createdAt: '2026-10-10T12:00:00.000Z',
            photoUrl: null,
            problem: null,
            anonymous: false,
            answers: [
              {
                label: 'O buraco está no meio da pista?',
                type: 'yes_no',
                display: 'Sim',
                risk: true,
              },
            ],
          },
        ],
      }),
    );
    renderPage();
    expect(await screen.findByText('O buraco está no meio da pista?')).toBeInTheDocument();
    // O selo fica no cartão da fila, colado à categoria.
    const badge = screen.getByText('Risco');
    expect(badge.closest('button')).toHaveTextContent('Buraco na via');
  });

  it('a failed detail offers to try again and the retry shows the form', async () => {
    panelReview.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Fotos do serviço')).toBeInTheDocument();
  });

  it('a failed queue offers to try again and the retry opens the first item', async () => {
    panelReviews.mockRejectedValueOnce(new TypeError('Failed to fetch'));
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Fotos do serviço')).toBeInTheDocument();
  });

  it('recusar com texto escrito avisa que o texto é descartado', async () => {
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    await user.type(screen.getByLabelText('Texto para quem relatou'), 'Buraco tapado.');
    await user.click(screen.getByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('dialog', { name: 'Recusar ocorrência' });
    await user.type(within(dialog).getByLabelText('Motivo para quem relatou'), 'Área particular.');
    expect(
      within(dialog).getByText(/O texto que você escreveu para publicar é descartado\./),
    ).toBeInTheDocument();
  });

  it('recusar abre o diálogo de recusa e recusa a ocorrência, cancelando a atividade', async () => {
    panelReject.mockResolvedValue(undefined as never);
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    // Publicar desativado não recebe foco: o campo diz o que falta.
    expect(screen.getByLabelText('Texto para quem relatou')).toHaveAccessibleDescription(
      'Escreva o texto antes de publicar.',
    );
    await user.click(screen.getByRole('button', { name: 'Recusar' }));
    const dialog = screen.getByRole('dialog', { name: 'Recusar ocorrência' });
    expect(
      within(dialog).getByText(metaText(/Buraco na via · Rua das Flores, 120/)),
    ).toBeInTheDocument();
    // O peso aparece antes de escrever; o que falta fica junto do campo.
    expect(
      within(dialog).getByText(/^O serviço registrado pela equipe Centro não é publicado/),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Escreva o motivo para quem relatou.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText('Motivo para quem relatou')).toHaveAccessibleDescription(
      /Escreva o motivo para quem relatou\.$/,
    );
    expect(
      within(dialog).getByRole('button', { name: 'Recusar e avisar' }),
    ).toHaveAccessibleDescription('Escreva o motivo para quem relatou.');
    await user.type(
      within(dialog).getByLabelText('Motivo para quem relatou'),
      'Área particular, não é da prefeitura.',
    );
    // O serviço já foi feito: o efeito diz que ele não é publicado, não que é "cancelado".
    expect(
      within(dialog).getByText(
        'O serviço registrado pela equipe Centro não é publicado; a ocorrência sai das filas e os cidadãos veem "Recusada". Não dá para desfazer.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).queryByText(/é cancelada/)).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Recusar e avisar' }));
    await waitFor(() =>
      expect(panelReject).toHaveBeenCalledWith(tenantId, 'bbbbbbb1-bbbb-4bbb-8bbb-bbbbbbbbbbbb', {
        reason: 'Área particular, não é da prefeitura.',
      }),
    );
    expect(await screen.findByText('Ocorrência recusada.')).toBeInTheDocument();
  });

  it('review queue opens the first item and shows the deadline with the queue rule', async () => {
    renderPage();
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`atividade=${holeId}`),
    );
    // A espera é neutra; o prazo (relógio único) leva a faixa e o marcador de prioridade.
    expect(screen.getByText('concluída há 1 dia')).toBeInTheDocument();
    expect(screen.getByText('Revisão atrasada há 2 dias')).toHaveAttribute('data-late', 'true');
    // Fila de 2: marcar as duas não separa nada, então "Mais atrasada" não aparece.
    expect(screen.queryByText('Mais atrasada')).not.toBeInTheDocument();
    expect(screen.getByText(/^Revisão vence/)).toHaveAttribute('data-late', 'false');
    // Sem endereço, a meta começa no setor.
    expect(screen.getByText(metaText('Parques · Sul'))).toBeInTheDocument();
    expect(screen.getByText(metaText('Rua das Flores, 120 · Obras · Centro'))).toBeInTheDocument();
    expect(
      screen.getByText(
        '2 atendimentos concluídos das suas secretarias. O cidadão só recebe depois que você publicar.',
      ),
    ).toBeInTheDocument();
  });

  it('keeps the draft per activity when switching items and clears it after publishing', async () => {
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    await user.type(screen.getByLabelText('Texto para quem relatou'), 'Buraco tapado.');
    await user.click(screen.getAllByRole('checkbox')[1]!);

    await user.click(screen.getByRole('button', { name: /Poda de árvore/ }));
    await screen.findByRole('heading', { name: 'Poda de árvore' });
    expect(screen.getByLabelText('Texto para quem relatou')).toHaveValue('');

    await user.click(screen.getByRole('button', { name: /Buraco na via/ }));
    await screen.findByRole('heading', { name: 'Buraco na via · Rua das Flores, 120' });
    expect(await screen.findByLabelText('Texto para quem relatou')).toHaveValue('Buraco tapado.');
    expect(screen.getByText(metaText('obrigatório · rascunho retomado'))).toBeInTheDocument();
    const [first, second] = screen.getAllByRole('checkbox') as [HTMLElement, HTMLElement];
    expect(first).toBeChecked();
    expect(second).not.toBeChecked();

    await user.click(publishButton());
    const dialog = screen.getByRole('dialog', { name: 'Publicar para os cidadãos?' });
    await user.click(within(dialog).getByRole('button', { name: 'Publicar agora' }));
    await screen.findByText('Publicado para os cidadãos.');
    expect(sessionStorage.length).toBe(0);
  });

  it('subtitle uses the singular for one item', async () => {
    panelReviews.mockResolvedValue({ total: 1, items: [hole] });
    renderPage();
    expect(
      await screen.findByText(
        '1 atendimento concluído das suas secretarias. O cidadão só recebe depois que você publicar.',
      ),
    ).toBeInTheDocument();
  });

  it('publish sends only the checked photos and the trimmed text', async () => {
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    const [first, second] = screen.getAllByRole('checkbox') as [HTMLElement, HTMLElement];
    expect(first).toBeChecked();
    expect(second).toBeChecked();
    await user.click(second);
    expect(screen.getByText('Não publicar')).toBeInTheDocument();

    // O relato do agente é interno: o texto começa vazio e só vem dele de propósito.
    const note = screen.getByLabelText('Texto para quem relatou');
    expect(note).toHaveValue('');
    expect(publishButton()).toBeDisabled();
    await user.click(screen.getByRole('button', { name: 'Usar o relato do agente' }));
    expect(note).toHaveValue('tapei o buraco c asfalto frio');
    await user.clear(note);
    await user.type(note, '  Buraco tapado com asfalto a frio.  ');
    await user.click(publishButton());

    // A confirmação mostra o texto e só as fotos marcadas; nada sai antes de confirmar.
    const dialog = screen.getByRole('dialog', { name: 'Publicar para os cidadãos?' });
    expect(within(dialog).getByText('Buraco tapado com asfalto a frio.')).toBeInTheDocument();
    const photos = within(dialog).getByRole('list', { name: 'Fotos que serão publicadas' });
    expect(within(photos).getAllByRole('listitem')).toHaveLength(1);
    expect(panelPublish).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole('button', { name: 'Publicar agora' }));

    await waitFor(() =>
      expect(panelPublish).toHaveBeenCalledWith(tenantId, holeId, {
        publicNote: 'Buraco tapado com asfalto a frio.',
        publishedPhotoIds: [photoA],
      }),
    );
    expect(await screen.findByText('Publicado para os cidadãos.')).toBeInTheDocument();
  });

  it('the footer note takes you to the text field', async () => {
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    // Empilhado, o campo fica abaixo da dobra: o aviso do rodapé leva até ele.
    const link = screen.getByRole('button', { name: 'Escreva o texto antes de publicar.' });
    expect(link.className).toMatch(/quiet/);
    await user.click(link);
    expect(screen.getByLabelText('Texto para quem relatou')).toHaveFocus();
  });

  it('publish is disabled with fewer than 10 characters', async () => {
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    const note = screen.getByLabelText('Texto para quem relatou');
    // Desativado, o rodapé diz o que falta (e o botão aponta para essa frase).
    expect(screen.getByText('Escreva o texto antes de publicar.')).toBeInTheDocument();
    await user.clear(note);
    await user.type(note, '  curto   ');
    expect(publishButton()).toBeDisabled();
    expect(publishButton()).toHaveAccessibleDescription('Faltam 5 caracteres no texto.');
    await user.type(note, ' agora sim');
    expect(publishButton()).toBeEnabled();
    expect(screen.queryByText(/caracteres no texto/)).not.toBeInTheDocument();
    expect(
      screen.getByText('Os 6 cidadãos recebem este texto e as 2 fotos marcadas.'),
    ).toBeInTheDocument();
    // Sem foto marcada, a ajuda diz que vai só o texto.
    for (const box of screen.getAllByRole('checkbox')) await user.click(box);
    expect(
      screen.getByText('Os 6 cidadãos recebem só este texto: nenhuma foto marcada.'),
    ).toBeInTheDocument();
  });

  it('the resumed-draft label goes away once the text is emptied', async () => {
    sessionStorage.setItem(
      `revisao:rascunho:${tenantId}:${holeId}`,
      JSON.stringify({ note: 'Buraco tapado.', checked: [] }),
    );
    const { user } = renderPage();
    expect(
      await screen.findByText(metaText('obrigatório · rascunho retomado')),
    ).toBeInTheDocument();
    await user.clear(screen.getByLabelText('Texto para quem relatou'));
    expect(screen.queryByText(metaText('obrigatório · rascunho retomado'))).not.toBeInTheDocument();
    expect(screen.getByText('obrigatório')).toBeInTheDocument();
  });

  it('opening an activity that left the queue shows "Esta atividade já saiu da fila."', async () => {
    const { user } = renderPage('/revisao?atividade=99999999-9999-4999-8999-999999999999');
    expect(await screen.findByText('Esta atividade já saiu da fila.')).toBeVisible();
    // Não abre a primeira nem a última: nenhum detalhe é pedido e a URL não muda.
    expect(panelReview).not.toHaveBeenCalled();
    expect(screen.getByTestId('location')).toHaveTextContent(
      'atividade=99999999-9999-4999-8999-999999999999',
    );
    // A fila segue usável.
    await user.click(screen.getByRole('button', { name: /Poda de árvore/ }));
    await screen.findByRole('heading', { name: 'Poda de árvore' });
    expect(screen.queryByText('Esta atividade já saiu da fila.')).not.toBeInTheDocument();
  });

  it('after publishing the next item opens and counts are invalidated', async () => {
    const { user, invalidate } = renderPage();
    await screen.findByText('Fotos do serviço');
    panelReviews.mockResolvedValue({ total: 1, items: [tree] });
    await publishAndConfirm(user);

    await screen.findByRole('heading', { name: 'Poda de árvore' });
    // A URL muda logo depois do título; em máquina lenta (CI) a checagem imediata falhava.
    await waitFor(() =>
      expect(screen.getByTestId('location')).toHaveTextContent(`atividade=${treeId}`),
    );
    expect(invalidate).toHaveBeenCalledWith({ queryKey: panelCountsKey(tenantId) });
    expect(panelReviews).toHaveBeenCalledTimes(2);
  });

  it('publishing a review does not refetch the published detail', async () => {
    const { user } = renderPage();
    await screen.findByText('Fotos do serviço');
    // Depois de publicar, o detalhe some do endpoint: buscá-lo de novo dá 404.
    panelReview.mockImplementation(async (_tenant, id) => {
      if (id === holeId) throw new ApiError(404, { code: 'work_order_not_found' });
      return detail(tree);
    });
    // A fila demora a voltar: o item publicado continua aberto nesse meio-tempo.
    let resolveQueue: (value: { total: number; items: WorkQueueItem[] }) => void = () => {};
    panelReviews.mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveQueue = resolve;
        }),
    );
    // Os contadores voltam antes da fila (como no painel): o contexto muda e o detalhe renderiza.
    panelCounts.mockResolvedValue({
      triage: 0,
      awaitingReview: 1,
      impeded: 0,
      stationQueue: 0,
      utilityPending: 0,
    });
    await publishAndConfirm(user);
    await screen.findByText('Publicado para os cidadãos.');
    await waitFor(() => expect(panelReviews).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(panelCounts).toHaveBeenCalledTimes(2));

    expect(panelReview.mock.calls.filter(([, id]) => id === holeId)).toHaveLength(1);
    expect(screen.queryByText(UNEXPECTED_ERROR_MESSAGE)).not.toBeInTheDocument();

    resolveQueue({ total: 1, items: [tree] });
    await screen.findByRole('heading', { name: 'Poda de árvore' });
    expect(panelReview.mock.calls.filter(([, id]) => id === holeId)).toHaveLength(1);
  });

  it('409 work_order_unavailable shows the notice and refetches', async () => {
    panelPublish.mockRejectedValue(new ApiError(409, { code: 'work_order_unavailable' }));
    const { user, invalidate } = renderPage();
    await screen.findByText('Fotos do serviço');
    panelReviews.mockResolvedValue({ total: 1, items: [tree] });
    await publishAndConfirm(user);

    expect(await screen.findByText('Esta atividade mudou. Atualizamos o painel.')).toBeVisible();
    await waitFor(() => expect(panelReviews).toHaveBeenCalledTimes(2));
    expect(invalidate).toHaveBeenCalledWith({ queryKey: panelCountsKey(tenantId) });
  });

  it('distance shows on site, far away or no location', async () => {
    const lost: WorkQueueItem = { ...tree, workOrderId: lostId, categoryName: 'Calçada' };
    panelReviews.mockResolvedValue({ total: 3, items: [hole, tree, lost] });
    panelReview.mockImplementation(async (_tenant, id) =>
      id === holeId
        ? detail(hole)
        : id === treeId
          ? detail(tree, { distanceM: 250 })
          : detail(lost, { distanceM: null }),
    );
    const { user } = renderPage();
    expect(await screen.findByText('No local (a 8 m)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Poda de árvore/ }));
    expect(await screen.findByText('Longe do local (a 250 m)')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Calçada/ }));
    expect(await screen.findByText('Sem localização na conclusão')).toBeInTheDocument();
  });

  it('empty queue shows the empty text', async () => {
    panelReviews.mockResolvedValue({ total: 0, items: [] });
    renderPage();
    expect(await screen.findByText('Nenhum atendimento aguardando revisão.')).toBeInTheDocument();
  });

  it('shows what the citizens reported, with or without a photo', async () => {
    renderPage();
    expect(
      await screen.findByRole('heading', { name: 'O que os cidadãos relataram' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Buraco grande na faixa da direita, carros desviando.'),
    ).toBeInTheDocument();
    expect(screen.getByAltText('Foto do relato 2026-000050')).toBeInTheDocument();
    expect(screen.getByText('sem foto')).toBeInTheDocument();
  });

  it('without service photos, warns and offers rework already asking for new photos', async () => {
    panelReview.mockImplementation(async () => detail(hole, { pendingPhotos: [] }));
    const { user } = renderPage();
    expect(
      await screen.findByText('Sem foto do serviço: quem relatou não vai ver o resultado.'),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Pedir novas fotos ao agente' }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByRole('checkbox', { name: /Tirar novas fotos/ })).toBeChecked();
  });
});
