import { ApiError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  type WorkflowTemplateVersionCreateBody,
  type WorkflowTemplateDetail,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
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

function stepNameInputs() {
  return screen.getAllByLabelText('Nome', { selector: 'input[id^="tstep-name-"]' });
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

describe('WorkflowTemplateEditorPage: foco e chave', () => {
  it('digitar o nome de uma etapa nova mantém o foco e gera a chave pelo nome', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar etapa' }));
    const input = stepNameInputs()[2]!;

    await user.clear(input);
    await user.type(input, 'Vistoria técnica');

    expect(stepNameInputs()[2]).toBe(input);
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Vistoria técnica');
    expect(screen.getByText('vistoria_tecnica')).toBeInTheDocument();
  });

  it('digitar o rótulo de uma transição salva mantém o foco e não muda a chave', async () => {
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo'))[0]!;

    await user.clear(input);
    await user.type(input, 'Encerrar');

    expect(screen.getAllByLabelText('Rótulo')[0]).toBe(input);
    expect(input).toHaveFocus();
    expect(screen.getByText('concluir')).toBeInTheDocument();
  });

  it('renomear uma etapa carregada não muda a chave', async () => {
    const user = renderEditor();
    const input = (
      await screen.findAllByLabelText('Nome', { selector: 'input[id^="tstep-name-"]' })
    )[0]!;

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
    await user.click(await screen.findByRole('button', { name: 'Adicionar transição' }));
    const input = screen.getAllByLabelText('Rótulo')[1]!;

    await user.clear(input);
    await user.type(input, 'Pedir vistoria');

    expect(screen.getByText('pedir_vistoria')).toBeInTheDocument();
  });

  it('trocar a origem não tira o foco', async () => {
    const user = renderEditor();
    const select = (await screen.findAllByLabelText('Origem'))[0]!;

    await user.selectOptions(select, 'concluida');

    expect(screen.getAllByLabelText('Origem')[0]).toBe(select);
    expect(select).toHaveFocus();
  });

  it('mostra a chave como texto e não tem campo para editá-la', async () => {
    renderEditor();
    await screen.findByText('triagem');

    expect(screen.queryByRole('textbox', { name: /chave/i })).not.toBeInTheDocument();
    expect(screen.getAllByText('Chave interna')).toHaveLength(3);
    expect(screen.getAllByText('Fixa: não muda mais.')).toHaveLength(3);
  });
});

describe('WorkflowTemplateEditorPage: ação do painel', () => {
  it('transição nova ligada a uma ação do painel publica com a chave reservada', async () => {
    const user = renderEditor();
    await user.click(await screen.findByRole('button', { name: 'Adicionar transição' }));
    const select = screen.getAllByLabelText('Ação do painel').at(-1)!;

    await user.selectOptions(select, 'recusar');
    await user.click(screen.getByRole('button', { name: 'Publicar nova versão' }));

    expect(lastPublishedDefinition().transitions[1]).toMatchObject({ key: 'recusar' });
  });
});

describe('WorkflowTemplateEditorPage: conferência antes de publicar', () => {
  it('publicar com problema mostra o quadro e não chama a API', async () => {
    const user = renderEditor();
    const input = (await screen.findAllByLabelText('Rótulo'))[0]!;
    await user.clear(input);
    await user.type(input, 'C');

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
    const input = (await screen.findAllByLabelText('Rótulo'))[0]!;
    await user.clear(input);
    await user.type(input, 'C');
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
