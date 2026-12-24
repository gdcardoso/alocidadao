import { ApiError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type StationRow,
  type WorkflowDetail,
  type WorkflowDraftSaveBody,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import { api } from '../../api';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
import { createExit, indexRow, keyboardFlowScript, openItem, panel } from '../../test/flow-builder';
import { ToastProvider } from '../../ui/Toast';
import { WorkflowEditorPage } from './WorkflowEditorPage';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeWorkflow: vi.fn(),
    backofficeTenantStations: vi.fn(),
    backofficeSaveWorkflowDraft: vi.fn(),
    backofficeValidateWorkflow: vi.fn(),
    backofficePublishWorkflow: vi.fn(),
  },
}));

// O diagrama (React Flow) não interessa aqui e precisa de medidas que o jsdom não tem.
vi.mock('../../workflow/WorkflowDiagram', () => ({ WorkflowDiagram: () => null }));

const backofficeContext = vi.mocked(api.backofficeContext);
const loadWorkflow = vi.mocked(api.backofficeWorkflow);
const listStations = vi.mocked(api.backofficeTenantStations);
const saveDraft = vi.mocked(api.backofficeSaveWorkflowDraft);
const validateWorkflow = vi.mocked(api.backofficeValidateWorkflow);
const publishWorkflow = vi.mocked(api.backofficePublishWorkflow);

const tenantId = '11111111-1111-4111-8111-111111111111';
const workflowId = '22222222-2222-4222-8222-222222222222';
const versionId = '33333333-3333-4333-8333-333333333333';
const worksId = '44444444-4444-4444-8444-444444444444';
const triageId = '55555555-5555-4555-8555-555555555555';
const doneId = '66666666-6666-4666-8666-666666666666';
const concludeId = '77777777-7777-4777-8777-777777777777';

const stations: StationRow[] = [
  {
    id: worksId,
    name: 'Secretaria de Obras',
    kind: 'regular',
    active: true,
    description: null,
    catalogId: '9b1f4c2d-0000-4000-8000-000000000001',
    categoryCount: 1,
    activeCategoryCount: 1,
    teamCount: 1,
    managerCount: 1,
    publishedWorkflowCount: 0,
  },
];

function draftWorkflow(): WorkflowDetail {
  return {
    id: workflowId,
    name: 'Buraco na via',
    description: null,
    isDefault: false,
    sourceTemplateVersionId: null,
    categories: [],
    versions: [
      {
        id: versionId,
        versionNumber: 1,
        status: 'draft',
        publishedAt: null,
        publishedByName: null,
        activeInstanceCount: 0,
        steps: [
          {
            id: triageId,
            key: 'triagem',
            name: 'Triagem',
            stepType: 'review',
            departmentId: worksId,
            departmentName: 'Secretaria de Obras',
            useCategoryDepartment: false,
            publicStatus: 'open',
            slaDays: 2,
            isInitial: true,
            visibleToCitizen: false,
            position: null,
            sortOrder: 0,
          },
          {
            id: doneId,
            key: 'concluida',
            name: 'Concluída',
            stepType: 'final',
            departmentId: null,
            departmentName: null,
            useCategoryDepartment: false,
            publicStatus: 'completed',
            slaDays: null,
            isInitial: false,
            visibleToCitizen: false,
            position: null,
            sortOrder: 1,
          },
        ],
        transitions: [
          {
            id: concludeId,
            key: 'concluir',
            label: 'Concluir',
            fromStepId: triageId,
            fromStepKey: 'triagem',
            toStepId: doneId,
            toStepKey: 'concluida',
            trigger: 'manual',
            allowedActors: ['manager'],
            requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
            visibleToCitizen: false,
            autoAfterDays: null,
            sortOrder: 0,
          },
        ],
      },
    ],
  };
}

function renderEditor() {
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
          <MemoryRouter
            initialEntries={[`/backoffice/prefeituras/${tenantId}/workflows/${workflowId}`]}
          >
            <Routes>
              <Route
                path="/backoffice/prefeituras/:id/workflows/:workflowId"
                element={<WorkflowEditorPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

/** Linha do índice do montador pelo começo do texto (nome da etapa ou rótulo da transição). */
function lastSaveBody(): WorkflowDraftSaveBody {
  const call = saveDraft.mock.calls.at(-1);
  if (!call) throw new Error('o rascunho não foi salvo');
  return call[2];
}

beforeEach(() => {
  vi.resetAllMocks();
  backofficeContext.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole: 'admin' });
  loadWorkflow.mockResolvedValue(draftWorkflow());
  listStations.mockResolvedValue({ items: stations });
  saveDraft.mockImplementation(async () => draftWorkflow());
  validateWorkflow.mockResolvedValue({ valid: true, issues: [] });
});

// Cada tecla redesenha a página inteira com o diagrama: no CI, digitar uma palavra passa dos 5 s
// padrão (aqui leva ~0,2 s).
describe('WorkflowEditorPage: foco ao digitar (#16)', { timeout: 20_000 }, () => {
  it('digitar o nome de uma etapa nova mantém o mesmo campo focado e o texto completo', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));
    const input = within(panel()).getByLabelText('Nome exibido');
    expect(input).toHaveFocus();

    await user.clear(input);
    await user.type(input, 'Vistoria técnica');

    const current = within(panel()).getByLabelText('Nome exibido');
    expect(current).toBe(input);
    expect(current).toHaveFocus();
    expect(current).toHaveValue('Vistoria técnica');
    expect(within(panel()).getByText('vistoria_tecnica')).toBeInTheDocument();
  });

  it('digitar o rótulo de uma transição nova mantém o foco', async () => {
    const user = renderEditor();
    const input = within(await createExit(user, 'Triagem', 'Concluída')).getByLabelText(
      'Rótulo do botão',
    );
    expect(input).toHaveFocus();

    await user.clear(input);
    await user.type(input, 'Pedir vistoria');

    const current = within(panel()).getByLabelText('Rótulo do botão');
    expect(current).toBe(input);
    expect(current).toHaveFocus();
    expect(within(panel()).getByText('pedir_vistoria')).toBeInTheDocument();
  });

  it('trocar a etapa de origem não tira o foco do campo', async () => {
    const user = renderEditor();
    const select = within(await openItem(user, 'Concluir')).getByLabelText('Etapa origem');

    await user.selectOptions(select, 'concluida');

    const current = within(panel()).getByLabelText('Etapa origem');
    expect(current).toBe(select);
    expect(current).toHaveFocus();
  });
});

describe('WorkflowEditorPage: foco nos outros campos (#16)', () => {
  it.each([
    ['Tipo de etapa', 'field'],
    ['Status público (cidadão)', 'in_progress'],
    ['Secretaria responsável', ''],
  ])('trocar "%s" de uma etapa não tira o foco', async (label, value) => {
    const user = renderEditor();
    const select = within(await openItem(user, 'Triagem')).getByLabelText(label);

    await user.selectOptions(select, value);

    expect(within(panel()).getByLabelText(label)).toBe(select);
    expect(select).toHaveFocus();
  });

  it.each([
    ['Etapa destino', 'triagem'],
    ['Gatilho', 'auto_timeout'],
  ])('trocar "%s" de uma transição não tira o foco', async (label, value) => {
    const user = renderEditor();
    const select = within(await openItem(user, 'Concluir')).getByLabelText(label);

    await user.selectOptions(select, value);

    expect(within(panel()).getByLabelText(label)).toBe(select);
    expect(select).toHaveFocus();
  });

  it('a etapa nova continua aberta e destacada enquanto o nome muda a chave', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));
    expect(indexRow('Etapa 3')).toHaveAttribute('aria-current', 'true');

    const input = within(panel()).getByLabelText('Nome exibido');
    await user.clear(input);
    await user.type(input, 'Vistoria');

    expect(within(panel()).getByText('vistoria')).toBeInTheDocument();
    expect(indexRow('Vistoria')).toHaveAttribute('aria-current', 'true');
  });
});

describe('WorkflowEditorPage: ação do painel', () => {
  it('transição nova ligada a uma ação do painel usa a chave reservada', async () => {
    const user = renderEditor();
    const card = await createExit(user, 'Triagem', 'Concluída');
    const label = within(card).getByLabelText('Rótulo do botão');
    await user.clear(label);
    await user.type(label, 'Atribuir a uma equipe');
    expect(within(card).getByText('atribuir_a_uma_equipe')).toBeInTheDocument();

    await user.selectOptions(within(card).getByLabelText('Ação do painel'), 'atribuir');
    expect(within(card).getByText('atribuir')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    expect(lastSaveBody().transitions[1]).toMatchObject({ key: 'atribuir' });
  });

  it('ligada a uma ação do painel, a transição não exige foto (#11, BUG-02)', async () => {
    const user = renderEditor();
    const card = await createExit(user, 'Triagem', 'Concluída');
    const photo = within(card).getByLabelText('Foto');
    await user.click(photo);
    expect(photo).toBeChecked();

    await user.selectOptions(within(card).getByLabelText('Ação do painel'), 'atribuir');
    // Marcada antes de ligar: continua desmarcável, com o porquê.
    expect(photo).toBeEnabled();
    expect(photo).toHaveAccessibleDescription(
      'Sem foto: o botão Atribuir equipe do painel não pede foto.',
    );
    await user.click(photo);
    expect(photo).not.toBeChecked();
    expect(photo).toBeDisabled();

    await user.selectOptions(within(card).getByLabelText('Ação do painel'), '');
    expect(photo).toBeEnabled();
    expect(photo).not.toHaveAccessibleDescription();
  });

  it('transição salva mostra a ação como texto, sem seletor', async () => {
    const user = renderEditor();
    const card = await openItem(user, 'Concluir');

    expect(
      within(card).queryByRole('combobox', { name: 'Ação do painel' }),
    ).not.toBeInTheDocument();
    expect(within(card).getByText('Nenhuma')).toBeInTheDocument();
  });
});

describe('WorkflowEditorPage: chave interna (#17)', () => {
  it('mostra a chave como texto e não tem campo para editá-la', async () => {
    const user = renderEditor();
    const step = await openItem(user, 'Triagem');

    expect(screen.queryByRole('textbox', { name: /chave/i })).not.toBeInTheDocument();
    expect(within(step).getByText('Chave interna')).toBeInTheDocument();
    expect(within(step).getByText('triagem')).toBeInTheDocument();
    expect(within(await openItem(user, 'Concluir')).getByText('concluir')).toBeInTheDocument();
  });

  it('renomear uma etapa salva não muda a chave', async () => {
    const user = renderEditor();
    const input = within(await openItem(user, 'Triagem')).getByLabelText('Nome exibido');

    await user.clear(input);
    await user.type(input, 'Triagem da secretaria');
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    expect(within(panel()).getByText('triagem')).toBeInTheDocument();
    expect(lastSaveBody().steps[0]).toMatchObject({
      key: 'triagem',
      name: 'Triagem da secretaria',
    });
  });

  it('remover e adicionar transição não repete chave', async () => {
    const user = renderEditor();
    await createExit(user, 'Triagem', 'Concluída');
    await createExit(user, 'Triagem', 'Concluída');
    await openItem(user, 'Encaminhar 2');
    await user.click(within(panel()).getByRole('button', { name: 'Remover' }));
    await user.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: 'Remover transição' }),
    );
    await createExit(user, 'Triagem', 'Concluída');

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    const keys = lastSaveBody().transitions.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(3);
  });
});

describe('WorkflowEditorPage: motivo da falha ao salvar (#18)', () => {
  /** Abre a transição Concluir e troca o rótulo por "C" (curto demais). */
  async function shortLabel(user: ReturnType<typeof userEvent.setup>) {
    const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo do botão');
    await user.clear(input);
    await user.type(input, 'C');
    return input;
  }

  it('rótulo de 1 letra mostra o quadro e não chama a API', async () => {
    const user = renderEditor();
    const input = await shortLabel(user);
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    const alert = screen.getByText('O rascunho não foi salvo. Corrija:').closest('[role="alert"]');
    expect(alert).toHaveTextContent(
      'Transição 1 ("C"): rótulo do botão: use de 2 a 80 caracteres.',
    );
    expect(saveDraft).not.toHaveBeenCalled();
    expect(input).toHaveValue('C');
  });

  it('o quadro vem para a tela e recebe o foco a cada tentativa', async () => {
    const original = Element.prototype.scrollIntoView;
    const scrollIntoView = vi.fn();
    Element.prototype.scrollIntoView = scrollIntoView;
    onTestFinished(() => {
      Element.prototype.scrollIntoView = original;
    });
    const user = renderEditor();
    await shortLabel(user);

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    const alert = screen.getByText('O rascunho não foi salvo. Corrija:').closest('[role="alert"]');
    expect(alert).toHaveFocus();
    expect(scrollIntoView).toHaveBeenCalledTimes(1);
    expect(scrollIntoView.mock.contexts[0]).toBe(alert);

    // Mesmo problema na tentativa seguinte: o quadro volta para a tela.
    await user.click(screen.getByRole('button', { name: 'Validar' }));
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
    expect(alert).toHaveFocus();
  });

  it('o quadro some quando o rascunho é alterado', async () => {
    const user = renderEditor();
    const input = await shortLabel(user);
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    expect(screen.getByText('O rascunho não foi salvo. Corrija:')).toBeInTheDocument();

    await user.type(input, 'oncluir');

    expect(screen.queryByText('O rascunho não foi salvo. Corrija:')).not.toBeInTheDocument();
  });

  it('mostra no quadro os problemas que a API devolve no 422', async () => {
    saveDraft.mockRejectedValue(
      new ApiError(422, {
        code: 'invalid_step_reference',
        issues: [
          {
            code: 'unknown_step_ref',
            stepKey: 'triagem',
            transitionKey: 'concluir',
            transitionIndex: 0,
            missingRef: 'destination',
            message: 'Transição "concluir" aponta para etapa de destino inexistente "concluida".',
          },
        ],
      }),
    );
    const user = renderEditor();
    const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo do botão');
    await user.type(input, ' agora');

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    // A API usa a mesma conferência do shared e devolve a posição: a frase cita o item.
    expect(
      await screen.findByRole('button', {
        name: 'Transição 1 ("Concluir agora"): a etapa de destino não existe mais. Escolha outra.',
      }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível concluir. Tente de novo.')).not.toBeInTheDocument();
    expect(input).toHaveValue('Concluir agora');
  });

  it('Validar com falha no salvamento mostra o quadro e não valida', async () => {
    const user = renderEditor();
    await shortLabel(user);

    await user.click(screen.getByRole('button', { name: 'Validar' }));

    expect(await screen.findByText('O rascunho não foi salvo. Corrija:')).toBeInTheDocument();
    expect(validateWorkflow).not.toHaveBeenCalled();
  });

  it('falha de rede continua com a mensagem geral e mantém o que foi digitado', async () => {
    saveDraft.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = renderEditor();
    const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo do botão');
    await user.type(input, ' agora');

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    expect(await screen.findByText(/Não foi possível/)).toBeInTheDocument();
    expect(screen.queryByText('O rascunho não foi salvo. Corrija:')).not.toBeInTheDocument();
    expect(input).toHaveValue('Concluir agora');
  });

  it('salvar envia o rascunho sem campos do formulário', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    const body = lastSaveBody();
    expect(body.steps.map((s) => s.key)).toEqual(['triagem', 'concluida', 'etapa_3']);
    for (const item of [...body.steps, ...body.transitions]) {
      expect(item).not.toHaveProperty('uid');
      expect(item).not.toHaveProperty('keyLocked');
    }
  });

  it('Validar com nome de workflow repetido mostra o quadro, não a mensagem geral', async () => {
    saveDraft.mockRejectedValue(new ApiError(409, { code: 'workflow_name_taken' }));
    const user = renderEditor();
    const name = await screen.findByLabelText('Nome');
    await user.type(name, ' 2');

    await user.click(screen.getByRole('button', { name: 'Validar' }));

    expect(
      await screen.findByText(
        'Nome do workflow: já existe outro workflow com este nome nesta prefeitura. Escolha outro nome.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText(/Não foi possível/)).not.toBeInTheDocument();
    expect(validateWorkflow).not.toHaveBeenCalled();
  });

  it.each([
    ['etapa', 'Triagem', 'Triagem'],
    ['transição', 'Concluir', 'Concluir'],
  ])(
    'salvar não fecha a %s aberta, mesmo com a API devolvendo ids novos',
    async (_kind, row, title) => {
      // A API regrava etapas e transições a cada gravação: os ids voltam outros.
      const saved = draftWorkflow();
      const version = saved.versions[0]!;
      version.steps = version.steps.map((s) => ({ ...s, id: `${s.id}-novo` }));
      version.transitions = version.transitions.map((t) => ({ ...t, id: `${t.id}-novo` }));
      saveDraft.mockImplementation(async () => {
        // Depois de gravar, a página recarrega o workflow: a leitura também traz os ids novos.
        loadWorkflow.mockResolvedValue(saved);
        return saved;
      });
      const user = renderEditor();
      await openItem(user, row);

      await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

      await vi.waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
      expect(await screen.findByText('Rascunho salvo.')).toBeInTheDocument();
      await vi.waitFor(() => expect(loadWorkflow).toHaveBeenCalledTimes(2));
      expect(within(panel()).getByRole('heading', { name: title })).toBeInTheDocument();
      expect(screen.queryByText(/Nenhum item aberto/)).not.toBeInTheDocument();
    },
  );

  it('Validar com sucesso mostra o resultado e mantém na tela o que foi salvo', async () => {
    const saved = draftWorkflow();
    saved.versions[0]!.transitions[0]!.label = 'Concluir agora';
    saveDraft.mockResolvedValue(saved);
    const user = renderEditor();
    const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo do botão');
    await user.type(input, ' agora');

    await user.click(screen.getByRole('button', { name: 'Validar' }));

    expect(
      await screen.findByText('Fluxo validado sem pendências. Pronto para publicar.'),
    ).toBeInTheDocument();
    expect(within(panel()).getByLabelText('Rótulo do botão')).toHaveValue('Concluir agora');
  });

  it('Publicar com falha ao salvar mostra o quadro e não publica', async () => {
    const user = renderEditor();
    await shortLabel(user);

    await user.click(screen.getByRole('button', { name: 'Publicar versão' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publicar versão' }),
    );

    expect(await screen.findByText('O rascunho não foi salvo. Corrija:')).toBeInTheDocument();
    expect(publishWorkflow).not.toHaveBeenCalled();
  });

  it('Publicar recusado pela validação mostra os problemas de validação', async () => {
    publishWorkflow.mockRejectedValue(
      new ApiError(422, {
        code: 'workflow_invalid',
        issues: [{ code: 'unreachable_step', message: 'A etapa "Concluída" não é alcançável.' }],
      }),
    );
    const user = renderEditor();

    await user.click(await screen.findByRole('button', { name: 'Publicar versão' }));
    await user.click(
      within(await screen.findByRole('dialog')).getByRole('button', { name: 'Publicar versão' }),
    );

    expect(await screen.findByText('A etapa "Concluída" não é alcançável.')).toBeInTheDocument();
    expect(screen.queryByText('O rascunho não foi salvo. Corrija:')).not.toBeInTheDocument();
  });
});

describe('WorkflowEditorPage: montador do fluxo (#10)', () => {
  it('clicar num problema do quadro abre o item no painel, com o problema junto do campo', async () => {
    const user = renderEditor();
    const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo do botão');
    await user.clear(input);
    await user.type(input, 'C');
    await user.click(within(panel()).getByRole('button', { name: 'Fechar' }));
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    const message = 'Transição 1 ("C"): rótulo do botão: use de 2 a 80 caracteres.';
    await user.click(screen.getByRole('button', { name: message }));

    expect(within(panel()).getByRole('heading', { name: 'C' })).toHaveFocus();
    expect(within(panel()).getByLabelText('Rótulo do botão')).toHaveAccessibleDescription(message);
    expect(indexRow('C, de Triagem')).toHaveTextContent('Corrigir');
  });

  it('clicar num problema do Validar abre a etapa citada', async () => {
    validateWorkflow.mockResolvedValue({
      valid: false,
      issues: [
        {
          code: 'unreachable_step',
          stepKey: 'concluida',
          message: 'A etapa "Concluída" não é alcançável.',
        },
        { code: 'no_reachable_completed_step', message: 'O fluxo precisa de uma etapa final.' },
      ],
    });
    const user = renderEditor();

    await user.click(await screen.findByRole('button', { name: 'Validar' }));
    await user.click(
      await screen.findByRole('button', { name: 'A etapa "Concluída" não é alcançável.' }),
    );

    expect(within(panel()).getByRole('heading', { name: 'Concluída' })).toHaveFocus();
    // Problema do fluxo todo, sem item: fica em texto.
    expect(
      screen.queryByRole('button', { name: 'O fluxo precisa de uma etapa final.' }),
    ).not.toBeInTheDocument();
    expect(screen.getByText('O fluxo precisa de uma etapa final.')).toBeInTheDocument();
  });

  it('o rascunho salvo depois de editar pelo painel tem o mesmo corpo dos cartões', async () => {
    const user = renderEditor();
    const step = await openItem(user, 'Triagem');
    await user.selectOptions(within(step).getByLabelText('Tipo de etapa'), 'field');
    await user.clear(within(step).getByLabelText('Prazo da etapa (dias)'));
    await user.type(within(step).getByLabelText('Prazo da etapa (dias)'), '5');
    await user.click(
      within(step).getByLabelText('Mostrar a secretaria ao cidadão no histórico do app'),
    );
    const transition = await openItem(user, 'Concluir');
    await user.selectOptions(within(transition).getByLabelText('Gatilho'), 'auto_timeout');
    await user.click(within(transition).getByLabelText('Foto'));

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    expect(lastSaveBody()).toEqual({
      name: 'Buraco na via',
      description: null,
      steps: [
        {
          key: 'triagem',
          name: 'Triagem',
          stepType: 'field',
          departmentId: worksId,
          useCategoryDepartment: false,
          publicStatus: 'open',
          slaDays: 5,
          isInitial: true,
          visibleToCitizen: true,
          position: null,
          sortOrder: 0,
        },
        {
          key: 'concluida',
          name: 'Concluída',
          stepType: 'final',
          departmentId: null,
          useCategoryDepartment: false,
          publicStatus: 'completed',
          slaDays: null,
          isInitial: false,
          visibleToCitizen: false,
          position: null,
          sortOrder: 1,
        },
      ],
      transitions: [
        {
          key: 'concluir',
          label: 'Concluir',
          fromStepKey: 'triagem',
          toStepKey: 'concluida',
          trigger: 'auto_timeout',
          allowedActors: ['system'],
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, photo: true },
          visibleToCitizen: false,
          autoAfterDays: 7,
          sortOrder: 0,
        },
      ],
    });
  });

  it('Duplicar e Remover pelo painel chegam ao rascunho salvo', async () => {
    const user = renderEditor();
    await openItem(user, 'Triagem');
    await user.click(within(panel()).getByRole('button', { name: 'Duplicar' }));
    expect(within(panel()).getByLabelText('Nome exibido')).toHaveValue('Triagem (cópia)');

    await openItem(user, 'Concluída');
    await user.click(within(panel()).getByRole('button', { name: 'Remover' }));
    const dialog = screen.getByRole('dialog', { name: 'Remover a etapa Concluída?' });
    expect(dialog).toHaveTextContent('1 transição ligada a ela também será removida.');
    await user.click(within(dialog).getByRole('button', { name: 'Remover etapa' }));
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    const body = lastSaveBody();
    expect(body.steps.map((s) => [s.key, s.isInitial])).toEqual([
      ['triagem', true],
      ['triagem_copia', false],
    ]);
    expect(body.transitions).toEqual([]);
  });

  it('versão publicada: o painel abre só para ler, sem as ações de mudar', async () => {
    const published = draftWorkflow();
    published.versions[0]!.status = 'published';
    published.versions[0]!.publishedAt = '2026-12-01T12:00:00.000Z';
    loadWorkflow.mockResolvedValue(published);
    const user = renderEditor();

    const step = await openItem(user, 'Triagem');

    expect(screen.queryByRole('button', { name: 'Adicionar etapa' })).not.toBeInTheDocument();
    expect(within(step).getByLabelText('Nome exibido')).toBeDisabled();
    expect(within(step).getByLabelText('Tipo de etapa')).toBeDisabled();
    for (const name of ['Duplicar', 'Remover', 'Saída para…']) {
      expect(within(step).queryByRole('button', { name })).not.toBeInTheDocument();
    }
    const transition = await openItem(user, 'Concluir');
    expect(within(transition).getByLabelText('Rótulo do botão')).toBeDisabled();
    expect(within(transition).queryByRole('button', { name: 'Remover' })).not.toBeInTheDocument();
  });

  it('marcar outra etapa como inicial tira a marca da atual, que não se desmarca sozinha', async () => {
    const user = renderEditor();
    const triagem = await openItem(user, 'Triagem');
    const initial = within(triagem).getByRole('checkbox', { name: 'Etapa inicial' });
    expect(initial).toBeChecked();
    expect(initial).toBeDisabled();
    expect(initial).toHaveAccessibleDescription(
      'O fluxo começa aqui. Para trocar, marque outra etapa como inicial.',
    );

    await user.click(within(triagem).getByRole('button', { name: 'Duplicar' }));
    const copy = await openItem(user, 'Triagem (cópia)');
    await user.click(within(copy).getByRole('checkbox', { name: 'Etapa inicial' }));
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    expect(lastSaveBody().steps.map((s) => [s.name, s.isInitial])).toEqual([
      ['Triagem', false],
      ['Triagem (cópia)', true],
      ['Concluída', false],
    ]);
  });

  it.each([
    ['Validar', async () => undefined],
    [
      'Publicar versão',
      async (user: ReturnType<typeof userEvent.setup>) =>
        user.click(
          within(await screen.findByRole('dialog')).getByRole('button', {
            name: 'Publicar versão',
          }),
        ),
    ],
  ])('%s grava antes o mesmo corpo editado pelo painel', async (action, confirm) => {
    publishWorkflow.mockResolvedValue(draftWorkflow());
    const user = renderEditor();
    const step = await openItem(user, 'Triagem');
    await user.selectOptions(
      within(step).getByLabelText('Status público (cidadão)'),
      'in_progress',
    );
    const transition = await openItem(user, 'Concluir');
    await user.click(within(transition).getByLabelText('Comentário'));

    await user.click(screen.getByRole('button', { name: action }));
    await confirm(user);

    await vi.waitFor(() => expect(saveDraft).toHaveBeenCalledTimes(1));
    const body = lastSaveBody();
    expect(body.steps[0]).toMatchObject({ key: 'triagem', publicStatus: 'in_progress' });
    expect(body.transitions[0]!.requirements).toEqual({
      ...EMPTY_TRANSITION_REQUIREMENTS,
      comment: true,
    });
  });

  it('só pelo teclado: criar, duplicar, ligar e remover sem perder o foco', async () => {
    const user = renderEditor();
    await keyboardFlowScript(user, {
      stepName: 'Nome exibido',
      transitionLabel: 'Rótulo do botão',
    });
  });
});
