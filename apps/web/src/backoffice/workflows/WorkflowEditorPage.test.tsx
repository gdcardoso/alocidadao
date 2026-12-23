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

/** Cartão da etapa N (a partir de 1), achado pelo campo de nome: o cabeçalho também tem "card" na classe. */
function stepCard(index: number) {
  const input = screen.getAllByLabelText('Nome exibido')[index - 1];
  if (!input) throw new Error(`etapa ${index} não encontrada`);
  return input.closest('div[class*="card"]') as HTMLElement;
}

function transitionCards() {
  return screen
    .getAllByLabelText('Rótulo do botão')
    .map((input) => input.closest('div[class*="card"]') as HTMLElement);
}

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

describe('WorkflowEditorPage: foco ao digitar (#16)', () => {
  it('digitar o nome de uma etapa nova mantém o mesmo campo focado e o texto completo', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));
    const input = within(stepCard(3)).getByLabelText('Nome exibido');

    await user.clear(input);
    await user.type(input, 'Vistoria técnica');

    const current = within(stepCard(3)).getByLabelText('Nome exibido');
    expect(current).toBe(input);
    expect(current).toHaveFocus();
    expect(current).toHaveValue('Vistoria técnica');
    expect(within(stepCard(3)).getByText('vistoria_tecnica')).toBeInTheDocument();
  });

  it('digitar o rótulo de uma transição nova mantém o foco', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar transição' }));
    const input = within(transitionCards()[1]!).getByLabelText('Rótulo do botão');

    await user.clear(input);
    await user.type(input, 'Pedir vistoria');

    const current = within(transitionCards()[1]!).getByLabelText('Rótulo do botão');
    expect(current).toBe(input);
    expect(current).toHaveFocus();
    expect(within(transitionCards()[1]!).getByText('pedir_vistoria')).toBeInTheDocument();
  });

  it('trocar a etapa de origem não tira o foco do campo', async () => {
    const user = renderEditor();
    const select = within(
      (await screen.findAllByLabelText('Etapa origem'))[0]!.closest(
        'div[class*="card"]',
      ) as HTMLElement,
    ).getByLabelText('Etapa origem');

    await user.selectOptions(select, 'concluida');

    const current = screen.getAllByLabelText('Etapa origem')[0]!;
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
    const select = (await screen.findAllByLabelText(label))[0]!;

    await user.selectOptions(select, value);

    expect(screen.getAllByLabelText(label)[0]).toBe(select);
    expect(select).toHaveFocus();
  });

  it.each([
    ['Etapa destino', 'triagem'],
    ['Gatilho', 'auto_timeout'],
  ])('trocar "%s" de uma transição não tira o foco', async (label, value) => {
    const user = renderEditor();
    const select = (await screen.findAllByLabelText(label))[0]!;

    await user.selectOptions(select, value);

    expect(screen.getAllByLabelText(label)[0]).toBe(select);
    expect(select).toHaveFocus();
  });

  it('a etapa nova continua destacada enquanto o nome muda a chave', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));
    expect(stepCard(3).className).toMatch(/cardHighlighted/);

    const input = within(stepCard(3)).getByLabelText('Nome exibido');
    await user.clear(input);
    await user.type(input, 'Vistoria');

    expect(within(stepCard(3)).getByText('vistoria')).toBeInTheDocument();
    expect(stepCard(3).className).toMatch(/cardHighlighted/);
  });
});

describe('WorkflowEditorPage: ação do painel', () => {
  it('transição nova ligada a uma ação do painel usa a chave reservada', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar transição' }));
    const card = transitionCards()[1]!;
    const label = within(card).getByLabelText('Rótulo do botão');
    await user.clear(label);
    await user.type(label, 'Atribuir a uma equipe');
    expect(within(card).getByText('atribuir_a_uma_equipe')).toBeInTheDocument();

    await user.selectOptions(within(card).getByLabelText('Ação do painel'), 'atribuir');
    expect(within(card).getByText('atribuir')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));
    expect(lastSaveBody().transitions[1]).toMatchObject({ key: 'atribuir' });
  });

  it('transição salva mostra a ação como texto, sem seletor', async () => {
    renderEditor();
    const card = (await screen.findAllByLabelText('Rótulo do botão'))[0]!.closest(
      'div[class*="card"]',
    ) as HTMLElement;

    expect(
      within(card).queryByRole('combobox', { name: 'Ação do painel' }),
    ).not.toBeInTheDocument();
    expect(within(card).getByText('Nenhuma')).toBeInTheDocument();
  });
});

describe('WorkflowEditorPage: chave interna (#17)', () => {
  it('mostra a chave como texto e não tem campo para editá-la', async () => {
    renderEditor();
    await screen.findByText('triagem');

    expect(screen.queryByRole('textbox', { name: /chave/i })).not.toBeInTheDocument();
    expect(screen.getAllByText('Chave interna')).toHaveLength(3);
    expect(screen.getByText('concluir')).toBeInTheDocument();
  });

  it('renomear uma etapa salva não muda a chave', async () => {
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Nome exibido'))[0]!;

    await user.clear(input);
    await user.type(input, 'Triagem da secretaria');
    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    expect(within(stepCard(1)).getByText('triagem')).toBeInTheDocument();
    expect(lastSaveBody().steps[0]).toMatchObject({
      key: 'triagem',
      name: 'Triagem da secretaria',
    });
  });

  it('remover e adicionar transição não repete chave', async () => {
    const user = renderEditor();
    const add = await screen.findByRole('button', { name: 'Adicionar transição' });
    await user.click(add);
    await user.click(add);
    await user.click(screen.getByRole('button', { name: 'Remover transição Encaminhar 2' }));
    await user.click(add);

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    const keys = lastSaveBody().transitions.map((t) => t.key);
    expect(new Set(keys).size).toBe(keys.length);
    expect(keys).toHaveLength(3);
  });
});

describe('WorkflowEditorPage: motivo da falha ao salvar (#18)', () => {
  it('rótulo de 1 letra mostra o quadro e não chama a API', async () => {
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;

    await user.clear(input);
    await user.type(input, 'C');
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
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
    await user.clear(input);
    await user.type(input, 'C');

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
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
    await user.clear(input);
    await user.type(input, 'C');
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
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
    await user.type(input, ' agora');

    await user.click(screen.getByRole('button', { name: 'Salvar rascunho' }));

    // A API usa a mesma conferência do shared e devolve a posição: a frase cita o cartão.
    expect(
      await screen.findByText(
        'Transição 1 ("Concluir agora"): a etapa de destino não existe mais. Escolha outra.',
      ),
    ).toBeInTheDocument();
    expect(screen.queryByText('Não foi possível concluir. Tente de novo.')).not.toBeInTheDocument();
    expect(input).toHaveValue('Concluir agora');
  });

  it('Validar com falha no salvamento mostra o quadro e não valida', async () => {
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
    await user.clear(input);
    await user.type(input, 'C');

    await user.click(screen.getByRole('button', { name: 'Validar' }));

    expect(await screen.findByText('O rascunho não foi salvo. Corrija:')).toBeInTheDocument();
    expect(validateWorkflow).not.toHaveBeenCalled();
  });

  it('falha de rede continua com a mensagem geral e mantém o que foi digitado', async () => {
    saveDraft.mockRejectedValue(new TypeError('Failed to fetch'));
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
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

  it('Validar com sucesso mostra o resultado e mantém na tela o que foi salvo', async () => {
    const saved = draftWorkflow();
    saved.versions[0]!.transitions[0]!.label = 'Concluir agora';
    saveDraft.mockResolvedValue(saved);
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
    await user.type(input, ' agora');

    await user.click(screen.getByRole('button', { name: 'Validar' }));

    expect(
      await screen.findByText('Fluxo validado sem pendências. Pronto para publicar.'),
    ).toBeInTheDocument();
    expect(screen.getAllByLabelText('Rótulo do botão')[0]).toHaveValue('Concluir agora');
  });

  it('Publicar com falha ao salvar mostra o quadro e não publica', async () => {
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo do botão'))[0]!;
    await user.clear(input);
    await user.type(input, 'C');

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
