import { ApiError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type WorkflowTemplateVersionCreateBody,
  type WorkflowTemplateDetail,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
import { createExit, indexRow, keyboardFlowScript, openItem, panel } from '../../test/flow-builder';
import { ToastProvider } from '../../ui/Toast';
import { WorkflowTemplateEditorPage } from './WorkflowTemplateEditorPage';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeWorkflowTemplate: vi.fn(),
    backofficeUpdateWorkflowTemplate: vi.fn(),
    backofficePublishWorkflowTemplateVersion: vi.fn(),
  },
}));

// O diagrama (React Flow) não interessa aqui e precisa de medidas que o jsdom não tem.
vi.mock('../../workflow/WorkflowDiagram', () => ({ WorkflowDiagram: () => null }));

const backofficeContext = vi.mocked(api.backofficeContext);
const loadTemplate = vi.mocked(api.backofficeWorkflowTemplate);
const publishVersion = vi.mocked(api.backofficePublishWorkflowTemplateVersion);
const updateTemplate = vi.mocked(api.backofficeUpdateWorkflowTemplate);

const templateId = '22222222-2222-4222-8222-222222222222';
const versionId = '33333333-3333-4333-8333-333333333333';

const PROBLEMS_TITLE = 'A versão não foi publicada. Corrija:';

function template(): WorkflowTemplateDetail {
  return {
    id: templateId,
    name: 'Buraco na via',
    description: null,
    suggestedCategory: 'Buraco na via',
    versions: [
      {
        id: versionId,
        versionNumber: 1,
        publishedAt: new Date('2026-12-01T12:00:00.000Z').toISOString(),
        publishedByName: 'Lucas',
        definition: {
          steps: [
            {
              key: 'triagem',
              name: 'Triagem',
              stepType: 'review',
              stationRole: 'Central',
              publicStatus: 'open',
              slaDays: 2,
              isInitial: true,
              visibleToCitizen: false,
              position: null,
              sortOrder: 0,
            },
            {
              key: 'concluida',
              name: 'Concluída',
              stepType: 'final',
              stationRole: null,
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
              trigger: 'manual',
              allowedActors: ['manager'],
              requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
              visibleToCitizen: false,
              autoAfterDays: null,
              sortOrder: 0,
            },
          ],
        },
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
          <MemoryRouter initialEntries={[`/backoffice/templates/${templateId}`]}>
            <Routes>
              <Route
                path="/backoffice/templates/:templateId"
                element={<WorkflowTemplateEditorPage />}
              />
            </Routes>
          </MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

function lastPublishedDefinition(): WorkflowTemplateVersionCreateBody {
  const call = publishVersion.mock.calls.at(-1);
  if (!call) throw new Error('a versão não foi publicada');
  return call[1];
}

beforeEach(() => {
  vi.resetAllMocks();
  backofficeContext.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole: 'admin' });
  loadTemplate.mockResolvedValue(template());
  publishVersion.mockImplementation(async () => template());
});

/** Abre a transição Concluir e troca o rótulo por "C" (curto demais). */
async function shortLabel(user: ReturnType<typeof userEvent.setup>) {
  const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo');
  await user.clear(input);
  await user.type(input, 'C');
  return input;
}

describe('WorkflowTemplateEditorPage: foco e chave', () => {
  it('digitar o nome de uma etapa nova mantém o foco e gera a chave pelo nome', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));
    const input = within(panel()).getByLabelText('Nome');
    expect(input).toHaveFocus();

    await user.clear(input);
    await user.type(input, 'Vistoria técnica');

    expect(within(panel()).getByLabelText('Nome')).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Vistoria técnica');
    expect(within(panel()).getByText('vistoria_tecnica')).toBeInTheDocument();
  });

  it('digitar o rótulo de uma transição salva mantém o foco e não muda a chave', async () => {
    const user = renderEditor();
    const input = within(await openItem(user, 'Concluir')).getByLabelText('Rótulo');

    await user.clear(input);
    await user.type(input, 'Encerrar');

    expect(within(panel()).getByLabelText('Rótulo')).toBe(input);
    expect(input).toHaveFocus();
    expect(within(panel()).getByText('concluir')).toBeInTheDocument();
  });

  it('renomear uma etapa carregada não muda a chave', async () => {
    const user = renderEditor();
    const input = within(await openItem(user, 'Triagem')).getByLabelText('Nome');

    await user.clear(input);
    await user.type(input, 'Triagem central');
    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    expect(lastPublishedDefinition().steps[0]).toMatchObject({
      key: 'triagem',
      name: 'Triagem central',
    });
  });

  it('a chave de uma transição nova acompanha o rótulo', async () => {
    const user = renderEditor();
    const input = within(await createExit(user, 'Triagem', 'Concluída')).getByLabelText('Rótulo');
    expect(input).toHaveFocus();

    await user.clear(input);
    await user.type(input, 'Pedir vistoria');

    expect(within(panel()).getByText('pedir_vistoria')).toBeInTheDocument();
  });

  it('trocar a origem não tira o foco', async () => {
    const user = renderEditor();
    const select = within(await openItem(user, 'Concluir')).getByLabelText('Origem');

    await user.selectOptions(select, 'concluida');

    expect(within(panel()).getByLabelText('Origem')).toBe(select);
    expect(select).toHaveFocus();
  });

  it('mostra a chave como texto e não tem campo para editá-la', async () => {
    const user = renderEditor();
    const step = await openItem(user, 'Triagem');

    expect(screen.queryByRole('textbox', { name: /chave/i })).not.toBeInTheDocument();
    expect(within(step).getByText('Chave interna')).toBeInTheDocument();
    expect(within(step).getByText('triagem')).toBeInTheDocument();
    expect(within(step).getByText('Fixa: não muda mais.')).toBeInTheDocument();
    const transition = await openItem(user, 'Concluir');
    expect(within(transition).getByText('Fixa: não muda mais.')).toBeInTheDocument();
  });
});

describe('WorkflowTemplateEditorPage: ação do painel', () => {
  it('transição nova ligada a uma ação do painel publica com a chave reservada', async () => {
    const user = renderEditor();
    const card = await createExit(user, 'Triagem', 'Concluída');

    await user.selectOptions(within(card).getByLabelText('Ação do painel'), 'recusar');
    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    expect(lastPublishedDefinition().transitions[1]).toMatchObject({ key: 'recusar' });
  });
});

describe('WorkflowTemplateEditorPage: conferência antes de publicar', () => {
  it('publicar com problema mostra o quadro e não chama a API', async () => {
    const user = renderEditor();
    const input = await shortLabel(user);

    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    const alert = screen.getByText(PROBLEMS_TITLE).closest('[role="alert"]');
    expect(alert).toHaveTextContent(
      'Transição 1 ("C"): rótulo do botão: use de 2 a 80 caracteres.',
    );
    expect(publishVersion).not.toHaveBeenCalled();
    expect(input).toHaveValue('C');
  });

  it('o quadro some quando a versão é alterada', async () => {
    const user = renderEditor();
    const input = await shortLabel(user);
    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));
    expect(screen.getByText(PROBLEMS_TITLE)).toBeInTheDocument();

    await user.type(input, 'oncluir');

    expect(screen.queryByText(PROBLEMS_TITLE)).not.toBeInTheDocument();
  });

  it('publica sem os campos do formulário e com a chave gerada da etapa nova', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));

    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    const definition = lastPublishedDefinition();
    expect(definition.steps.map((s) => s.key)).toEqual(['triagem', 'concluida', 'etapa_3']);
    for (const item of [...definition.steps, ...definition.transitions]) {
      expect(item).not.toHaveProperty('uid');
      expect(item).not.toHaveProperty('keyLocked');
    }
  });

  it('o 422 de validação da API continua no quadro de pendências', async () => {
    publishVersion.mockRejectedValue(
      new ApiError(422, {
        code: 'workflow_invalid',
        issues: [{ code: 'unreachable_step', message: 'A etapa "Etapa 3" não é alcançável.' }],
      }),
    );
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));

    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    expect(await screen.findByText('A etapa "Etapa 3" não é alcançável.')).toBeInTheDocument();
    expect(screen.getByText('Corrija as pendências antes de publicar:')).toBeInTheDocument();
    expect(screen.queryByText(PROBLEMS_TITLE)).not.toBeInTheDocument();
  });

  it('Salvar dados com nome repetido diz o motivo', async () => {
    updateTemplate.mockRejectedValue(new ApiError(409, { code: 'template_name_taken' }));
    const user = renderEditor();

    await user.click(await screen.findByRole('button', { name: 'Salvar dados' }));

    expect(
      await screen.findByText('Já existe um template com este nome. Escolha outro nome.'),
    ).toBeInTheDocument();
  });
});

describe('WorkflowTemplateEditorPage: montador do fluxo (#10)', () => {
  it('clicar num problema do quadro abre o item, com o problema junto do campo', async () => {
    const user = renderEditor();
    await shortLabel(user);
    await user.click(within(panel()).getByRole('button', { name: 'Fechar' }));
    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    const message = 'Transição 1 ("C"): rótulo do botão: use de 2 a 80 caracteres.';
    await user.click(screen.getByRole('button', { name: message }));

    expect(within(panel()).getByRole('heading', { name: 'C' })).toHaveFocus();
    expect(within(panel()).getByLabelText('Rótulo')).toHaveAccessibleDescription(message);
    expect(indexRow('C, de Triagem')).toHaveTextContent('Corrigir');
  });

  it('clicar numa pendência do 422 abre a etapa citada', async () => {
    publishVersion.mockRejectedValue(
      new ApiError(422, {
        code: 'workflow_invalid',
        issues: [
          {
            code: 'station_role_required',
            stepKey: 'triagem',
            message: 'A etapa "Triagem" precisa do papel da secretaria.',
          },
        ],
      }),
    );
    const user = renderEditor();

    await user.click(await screen.findByRole('button', { name: 'Publicar nova versão' }));
    await user.click(
      await screen.findByRole('button', {
        name: 'A etapa "Triagem" precisa do papel da secretaria.',
      }),
    );

    expect(within(panel()).getByRole('heading', { name: 'Triagem' })).toHaveFocus();
    expect(indexRow('Triagem')).toHaveTextContent('Corrigir');
  });

  it('a definição publicada depois de editar pelo painel tem o mesmo corpo dos cartões', async () => {
    const user = renderEditor();
    const step = await openItem(user, 'Triagem');
    await user.selectOptions(within(step).getByLabelText('Tipo'), 'field');
    await user.clear(within(step).getByLabelText('Papel da secretaria (ex.: Obras)'));
    await user.type(within(step).getByLabelText('Papel da secretaria (ex.: Obras)'), 'Obras');
    await user.click(within(step).getByLabelText('Visível ao cidadão'));
    const transition = await openItem(user, 'Concluir');
    await user.selectOptions(within(transition).getByLabelText('Gatilho'), 'auto_timeout');
    await user.click(within(transition).getByLabelText('Motivo'));
    await openItem(user, 'Concluída');
    await user.click(within(panel()).getByRole('button', { name: 'Duplicar' }));

    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    expect(lastPublishedDefinition()).toEqual({
      steps: [
        {
          key: 'triagem',
          name: 'Triagem',
          stepType: 'field',
          stationRole: 'Obras',
          publicStatus: 'open',
          slaDays: 2,
          isInitial: true,
          visibleToCitizen: true,
          position: null,
          sortOrder: 0,
        },
        {
          key: 'concluida',
          name: 'Concluída',
          stepType: 'final',
          stationRole: null,
          publicStatus: 'completed',
          slaDays: null,
          isInitial: false,
          visibleToCitizen: false,
          position: null,
          sortOrder: 1,
        },
        {
          key: 'concluida_copia',
          name: 'Concluída (cópia)',
          stepType: 'final',
          stationRole: null,
          publicStatus: 'completed',
          slaDays: null,
          isInitial: false,
          visibleToCitizen: false,
          position: null,
          sortOrder: 2,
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
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, reason: true },
          visibleToCitizen: false,
          autoAfterDays: 7,
          sortOrder: 0,
        },
      ],
    });
  });

  it('sem papel de administrador, o painel abre só para ler', async () => {
    backofficeContext.mockResolvedValue({
      user: { id: 'u', name: 'Ana' },
      platformRole: 'support',
    });
    const user = renderEditor();

    const step = await openItem(user, 'Triagem');

    expect(screen.queryByRole('button', { name: 'Adicionar etapa' })).not.toBeInTheDocument();
    expect(within(step).getByLabelText('Nome')).toBeDisabled();
    for (const name of ['Duplicar', 'Remover', 'Saída para…']) {
      expect(within(step).queryByRole('button', { name })).not.toBeInTheDocument();
    }
    expect(
      within(step).getByRole('checkbox', { name: 'Etapa inicial' }),
    ).toHaveAccessibleDescription('O fluxo começa aqui.');
    const transition = await openItem(user, 'Concluir');
    expect(within(transition).getByLabelText('Rótulo')).toBeDisabled();
    expect(within(transition).getByLabelText('Gatilho')).toBeDisabled();
    expect(within(transition).getByLabelText('Comentário')).toBeDisabled();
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
    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    expect(lastPublishedDefinition().steps.map((s) => [s.name, s.isInitial])).toEqual([
      ['Triagem', false],
      ['Triagem (cópia)', true],
      ['Concluída', false],
    ]);
  });

  it('só pelo teclado: criar, duplicar, ligar e remover sem perder o foco', async () => {
    const user = renderEditor();
    await keyboardFlowScript(user, { stepName: 'Nome', transitionLabel: 'Rótulo' });
  });

  it('a confirmação de remover diz que a mudança vale ao publicar a nova versão', async () => {
    const user = renderEditor();
    const step = await openItem(user, 'Triagem');

    await user.click(within(step).getByRole('button', { name: 'Remover' }));

    expect(screen.getByRole('dialog', { name: 'Remover a etapa Triagem?' })).toHaveTextContent(
      '1 transição ligada a ela também será removida. A mudança só vale quando a nova versão for publicada.',
    );
  });
});
