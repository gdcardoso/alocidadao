import type { TenantDetail } from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { createPanelSession } from '../../../session/panel-session';
import { SessionProvider } from '../../../session/SessionProvider';
import { ToastProvider } from '../../../ui/Toast';
import { CategoriesTab } from './CategoriesTab';

vi.mock('../../../api', () => ({
  api: {
    backofficeTenantCategories: vi.fn(),
    backofficeTenantWorkflows: vi.fn(),
    backofficeSetCategoryWorkflow: vi.fn(),
    backofficeSetCategoryQuestions: vi.fn(),
  },
}));

const load = vi.mocked(api.backofficeTenantCategories);
const loadWorkflows = vi.mocked(api.backofficeTenantWorkflows);
const setCategoryWorkflow = vi.mocked(api.backofficeSetCategoryWorkflow);
const setQuestions = vi.mocked(api.backofficeSetCategoryQuestions);

const tenant = { id: '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b' } as unknown as TenantDetail;

function renderTab(isAdmin = false, onOpenPanel = vi.fn()) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <ToastProvider>
          <CategoriesTab tenant={tenant} isAdmin={isAdmin} onOpenPanel={onOpenPanel} />
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return onOpenPanel;
}

const pothole = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Buraco',
  icon: 'construction',
  iconGroup: 'infrastructure' as const,
  departmentId: '11111111-1111-4111-8111-111111111111',
  departmentName: 'Obras',
  workflowId: null,
  workflowName: null,
  defaultDeadlineDays: 5,
  clusterRadiusM: 50,
  active: true,
  questions: [],
};

describe('CategoriesTab', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    loadWorkflows.mockResolvedValue({
      items: [
        {
          id: '55555555-5555-4555-8555-555555555555',
          name: 'Buraco 3 Postos',
          description: null,
          isDefault: false,
          sourceTemplateVersionId: null,
          publishedVersionNumber: 1,
          hasDraft: false,
          categories: [],
          versions: [],
        },
      ],
    });
  });

  it('shows the rows read-only for support and opens the panel at /categorias', async () => {
    load.mockResolvedValue({ items: [pothole] });
    const onOpenPanel = renderTab(false);

    expect(await screen.findByText('Buraco')).toBeInTheDocument();
    expect(screen.getByText('50 m')).toBeInTheDocument();
    expect(screen.getByText('Fluxo padrão')).toBeInTheDocument();
    expect(load).toHaveBeenCalledWith(tenant.id);
    expect(screen.queryByRole('combobox')).toBeNull();

    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Abrir Categorias no painel' }));
    expect(onOpenPanel).toHaveBeenCalledWith('/categorias');
  });

  it('allows admin to change the workflow of a category', async () => {
    load.mockResolvedValue({ items: [pothole] });
    setCategoryWorkflow.mockResolvedValue({
      ...pothole,
      workflowId: '55555555-5555-4555-8555-555555555555',
      workflowName: 'Buraco 3 Postos',
    });
    renderTab(true);

    const user = userEvent.setup();
    const select = await screen.findByLabelText('Workflow de Buraco');
    await user.selectOptions(select, '55555555-5555-4555-8555-555555555555');
    // Não salva ao escolher: a confirmação diz o efeito antes.
    expect(setCategoryWorkflow).not.toHaveBeenCalled();
    const dialog = await screen.findByRole('dialog', { name: 'Trocar o fluxo de Buraco?' });
    expect(
      within(dialog).getByText(
        'As novas ocorrências de Buraco passam a seguir Buraco 3 Postos. As que já estão abertas continuam no fluxo em que estão.',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Trocar fluxo' }));
    expect(setCategoryWorkflow).toHaveBeenCalledWith(tenant.id, pothole.id, {
      workflowId: '55555555-5555-4555-8555-555555555555',
    });
    expect(await screen.findByText('Buraco passa a seguir Buraco 3 Postos.')).toBeInTheDocument();
  });

  it('cancelling the workflow change saves nothing and keeps the current workflow', async () => {
    load.mockResolvedValue({ items: [pothole] });
    renderTab(true);
    const user = userEvent.setup();
    const select = await screen.findByLabelText('Workflow de Buraco');
    await user.selectOptions(select, '55555555-5555-4555-8555-555555555555');
    await user.click(await screen.findByRole('button', { name: 'Cancelar' }));
    expect(setCategoryWorkflow).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(select).toHaveValue(pothole.workflowId ?? '');
  });

  it('shows an alert when loading fails', async () => {
    load.mockRejectedValue(new Error('boom'));
    renderTab(false);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível carregar');
  });

  describe('perguntas da abertura', () => {
    const pista = {
      id: '22222222-2222-4222-8222-222222222222',
      text: 'O buraco está no meio da pista?',
      risk: true,
    };
    const acidente = {
      id: '33333333-3333-4333-8333-333333333333',
      text: 'Já causou acidente?',
      risk: false,
    };

    async function openDialog(questions = [pista, acidente]) {
      load.mockResolvedValue({ items: [{ ...pothole, questions }] });
      renderTab(true);
      const user = userEvent.setup();
      const label =
        questions.length === 0
          ? 'Nenhuma'
          : questions.length === 1
            ? '1 pergunta'
            : `${questions.length} perguntas`;
      await user.click(
        await screen.findByRole('button', { name: `Perguntas de Buraco: ${label}. Editar` }),
      );
      const dialog = await screen.findByRole('dialog', {
        name: 'Perguntas na abertura · Buraco',
      });
      return { user, dialog };
    }

    it('o suporte vê a contagem sem botão de editar', async () => {
      load.mockResolvedValue({ items: [{ ...pothole, questions: [pista] }] });
      renderTab(false);
      expect(await screen.findByText('1 pergunta')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /Perguntas de Buraco/ })).toBeNull();
    });

    it('o Admin edita texto e risco, reordena, remove e salva a lista inteira', async () => {
      const { user, dialog } = await openDialog();
      const first = within(dialog).getByLabelText('Pergunta 1');
      expect(first).toHaveValue(pista.text);

      await user.click(within(dialog).getByRole('button', { name: 'Descer pergunta 1' }));
      // O foco segue a pergunta movida, agora na última posição (o "Subir" ainda funciona).
      expect(within(dialog).getByLabelText('Pergunta 1')).toHaveValue(acidente.text);
      expect(within(dialog).getByRole('button', { name: 'Subir pergunta 2' })).toHaveFocus();

      await user.click(
        within(dialog).getByRole('checkbox', {
          name: 'Indica risco quando a resposta é Sim, pergunta 1',
        }),
      );
      await user.clear(within(dialog).getByLabelText('Pergunta 1'));
      await user.type(within(dialog).getByLabelText('Pergunta 1'), '  Já houve acidente?  ');

      setQuestions.mockResolvedValue({ ...pothole, questions: [] });
      await user.click(within(dialog).getByRole('button', { name: 'Salvar perguntas' }));
      expect(setQuestions).toHaveBeenCalledWith(tenant.id, pothole.id, {
        questions: [{ id: acidente.id, text: 'Já houve acidente?', risk: true }, { ...pista }],
      });
      expect(await screen.findByText('Perguntas de Buraco salvas.')).toBeInTheDocument();
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    it('remover leva o foco para a pergunta vizinha e, sem nenhuma, para "Adicionar pergunta"', async () => {
      const { user, dialog } = await openDialog([pista]);
      await user.click(within(dialog).getByRole('button', { name: 'Remover pergunta 1' }));
      expect(within(dialog).getByText(/Sem perguntas/)).toBeInTheDocument();
      expect(within(dialog).getByRole('button', { name: 'Adicionar pergunta' })).toHaveFocus();
    });

    it('nova pergunta recebe o foco; com 5, o botão desativa e diz o limite', async () => {
      const { user, dialog } = await openDialog([]);
      const add = within(dialog).getByRole('button', { name: 'Adicionar pergunta' });
      // Sem perguntas, não há o que corrigir: a ajuda de mudar o sentido só vem com a lista.
      expect(within(dialog).queryByText(/Corrigir o texto mantém a pergunta/)).toBeNull();
      for (let i = 1; i <= 5; i += 1) {
        await user.click(add);
        expect(within(dialog).getByLabelText(`Pergunta ${i}`)).toHaveFocus();
        await user.keyboard(`Pergunta número ${i}?`);
      }
      expect(within(dialog).getByText(/Corrigir o texto mantém a pergunta/)).toBeVisible();
      expect(add).toBeDisabled();
      expect(within(dialog).getByText('Limite de 5 perguntas.')).toBeInTheDocument();
    });

    it('mostra o erro ao lado do campo e não salva texto vazio ou repetido', async () => {
      const { user, dialog } = await openDialog([pista]);
      await user.click(within(dialog).getByRole('button', { name: 'Adicionar pergunta' }));
      await user.click(within(dialog).getByRole('button', { name: 'Salvar perguntas' }));
      const empty = within(dialog).getByLabelText('Pergunta 2');
      expect(empty).toHaveAttribute('aria-invalid', 'true');
      expect(empty).toHaveAccessibleDescription('Escreva a pergunta.');
      expect(empty).toHaveFocus();

      await user.type(empty, 'o buraco esta no meio da PISTA?');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar perguntas' }));
      expect(empty).toHaveAccessibleDescription('Esta pergunta já está na lista.');
      expect(setQuestions).not.toHaveBeenCalled();
    });

    it('a falha ao salvar aparece no rodapé e mantém o diálogo aberto', async () => {
      const { user, dialog } = await openDialog([pista]);
      await user.click(within(dialog).getByRole('checkbox'));
      setQuestions.mockRejectedValue(new Error('boom'));
      await user.click(within(dialog).getByRole('button', { name: 'Salvar perguntas' }));
      expect(await within(dialog).findByRole('alert')).toBeInTheDocument();
      expect(screen.getByRole('dialog')).toBeInTheDocument();
    });
  });
});
