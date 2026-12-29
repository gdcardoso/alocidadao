import { ApiError } from '@alocidadao/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import { Route } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { ActivityEditorPage } from './ActivityEditorPage';
import { newField } from './catalog-rules';
import { activity, formDetail, group, problem, renderAt } from './test-helpers';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeActivityGroups: vi.fn(),
    backofficeProblems: vi.fn(),
    backofficeForms: vi.fn(),
    backofficeForm: vi.fn(),
    backofficeActivity: vi.fn(),
    backofficeCreateActivity: vi.fn(),
    backofficeUpdateActivity: vi.fn(),
  },
}));

const mocked = vi.mocked(api);

const vias = group('Vias e Pavimentação');
const buraco = problem('Buraco', { risk: true });
const cratera = problem('Cratera');
const padrao = formDetail('Formulário padrão', { isDefault: true });
const link = { ...newField('link'), label: 'Emitir guia' };
const tributos = formDetail('Tributos', {
  definition: { ...padrao.definition, fields: [link] },
});
const tapa = activity('Tapa-buraco', {
  groupId: vias.id,
  groupName: vias.name,
  problems: [
    { id: buraco.id, name: buraco.name, risk: true },
    { id: cratera.id, name: cratera.name, risk: false },
  ],
  releasedTenantCount: 3,
});

function asRole(platformRole: 'admin' | 'support') {
  mocked.backofficeContext.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole });
}

function renderEditor(path: string) {
  return renderAt(
    path,
    <Route path="/backoffice/atividades/:id" element={<ActivityEditorPage />} />,
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  asRole('admin');
  mocked.backofficeActivityGroups.mockResolvedValue({ items: [vias] });
  mocked.backofficeProblems.mockResolvedValue({ items: [buraco, cratera] });
  mocked.backofficeForms.mockResolvedValue({ items: [padrao, tributos] });
  mocked.backofficeForm.mockImplementation(async (id) => (id === tributos.id ? tributos : padrao));
  mocked.backofficeActivity.mockResolvedValue(tapa);
});

const phone = () => within(screen.getByRole('region', { name: 'Pré-visualização no celular' }));

describe('ActivityEditorPage', () => {
  it('cria uma atividade com um problema do catálogo e um novo, sem tocar no código', async () => {
    mocked.backofficeCreateActivity.mockResolvedValue(
      activity('Teste', {
        problems: [
          { id: cratera.id, name: 'Cratera', risk: false },
          { id: '00000000-0000-4000-8000-0000000000ff', name: 'Afundamento', risk: true },
        ],
      }),
    );
    const { user } = renderEditor('/backoffice/atividades/nova');
    await user.type(await screen.findByLabelText('Nome da atividade'), 'Teste');
    await user.selectOptions(screen.getByLabelText('Categoria interna'), vias.id);
    await user.click(screen.getByRole('radio', { name: 'Árvores' }));
    await user.click(screen.getByRole('checkbox', { name: 'Zona Rural' }));

    const add = screen.getByLabelText('Adicionar problema');
    await user.type(add, 'crat');
    await user.click(screen.getByRole('button', { name: /Adicionar Cratera/ }));
    await user.type(add, 'Afundamento');
    await user.click(screen.getByRole('checkbox', { name: 'Indica risco' }));
    await user.click(screen.getByRole('button', { name: 'Criar e adicionar' }));
    const list = screen.getByRole('list', { name: 'Problemas, na ordem do select' });
    expect(
      within(list)
        .getAllByRole('listitem')
        .map((item) => item.textContent),
    ).toEqual([expect.stringContaining('Cratera'), expect.stringContaining('Afundamento')]);

    // A pré-visualização acompanha: o select com os dois e o "Outro" no fim.
    const select = await phone().findByRole('combobox', { name: /Qual é o problema/ });
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Escolha', 'Cratera', 'Afundamento', 'Outro']);

    await user.click(screen.getByRole('button', { name: 'Criar atividade' }));
    await waitFor(() =>
      expect(mocked.backofficeCreateActivity).toHaveBeenCalledWith({
        name: 'Teste',
        icon: 'trees',
        groupId: vias.id,
        zones: ['urban', 'rural'],
        problemIds: [cratera.id],
        newProblems: [{ name: 'Afundamento', risk: true }],
        allowOther: true,
        formId: null,
        clusterRadiusM: 50,
        mode: 'request',
      }),
    );
    expect(mocked.backofficeUpdateActivity).not.toHaveBeenCalled();
  });

  it('sem os campos obrigatórios, diz o que falta e não envia', async () => {
    const { user } = renderEditor('/backoffice/atividades/nova');
    await user.click(await screen.findByRole('button', { name: 'Criar atividade' }));
    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('escreva o nome da atividade.');
    expect(alert).toHaveTextContent('escolha o ícone.');
    expect(alert).toHaveTextContent('adicione ao menos um problema.');
    expect(mocked.backofficeCreateActivity).not.toHaveBeenCalled();
  });

  it('reordena os problemas pelo teclado e salva a nova ordem', async () => {
    mocked.backofficeUpdateActivity.mockResolvedValue({
      ...tapa,
      problems: [tapa.problems[1]!, tapa.problems[0]!],
    });
    const { user } = renderEditor(`/backoffice/atividades/${tapa.id}`);
    const down = await screen.findByRole('button', { name: 'Mover “Buraco” para baixo' });
    down.focus();
    await user.keyboard('{Enter}');
    const list = screen.getByRole('list', { name: 'Problemas, na ordem do select' });
    expect(within(list).getAllByRole('listitem')[0]).toHaveTextContent('Cratera');
    // O risco aparece como texto em cada linha.
    expect(within(list).getByText('Risco')).toBeVisible();
    expect(within(list).getByText('Sem risco')).toBeVisible();
    expect(
      screen.getByText(/Vale para todas as prefeituras que liberaram a atividade/),
    ).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(mocked.backofficeUpdateActivity).toHaveBeenCalledWith(
        tapa.id,
        expect.objectContaining({ problemIds: [cratera.id, buraco.id], newProblems: [] }),
      ),
    );
  });

  it('um problema novo no meio da lista sai na ordem certa com um segundo envio', async () => {
    const novoId = '00000000-0000-4000-8000-0000000000ee';
    mocked.backofficeUpdateActivity
      .mockResolvedValueOnce({
        ...tapa,
        problems: [...tapa.problems, { id: novoId, name: 'Afundamento', risk: false }],
      })
      .mockResolvedValueOnce(tapa);
    const { user } = renderEditor(`/backoffice/atividades/${tapa.id}`);
    await user.type(await screen.findByLabelText('Adicionar problema'), 'Afundamento{Enter}');
    await user.click(screen.getByRole('button', { name: 'Mover “Afundamento” para cima' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() => expect(mocked.backofficeUpdateActivity).toHaveBeenCalledTimes(2));
    expect(mocked.backofficeUpdateActivity).toHaveBeenLastCalledWith(tapa.id, {
      problemIds: [buraco.id, novoId, cratera.id],
    });
  });

  it('"só link" com formulário sem link avisa; com o de Tributos, mostra o botão', async () => {
    const { user } = renderEditor(`/backoffice/atividades/${tapa.id}`);
    await user.click(await screen.findByRole('radio', { name: /Só link/ }));
    expect(await phone().findByText(/não tem nenhum link/)).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(screen.getByRole('alert')).toHaveTextContent('“só link” pede um formulário');
    await user.selectOptions(screen.getByLabelText('Formulário'), tributos.id);
    expect(await phone().findByText('Emitir guia')).toBeVisible();
  });

  it('nome repetido volta da API sob o campo', async () => {
    mocked.backofficeUpdateActivity.mockRejectedValue(new ApiError(409, { code: 'name_taken' }));
    const { user } = renderEditor(`/backoffice/atividades/${tapa.id}`);
    const name = await screen.findByLabelText('Nome da atividade');
    await user.clear(name);
    await user.type(name, 'Poda');
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    expect(await screen.findByText('Já existe uma atividade com este nome.')).toBeVisible();
  });

  it('suporte vê o editor só para leitura', async () => {
    asRole('support');
    renderEditor(`/backoffice/atividades/${tapa.id}`);
    expect(await screen.findByLabelText('Nome da atividade')).toBeDisabled();
    expect(await screen.findByText('Só o Admin da equipe altera o catálogo.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
    expect(screen.queryByLabelText('Adicionar problema')).not.toBeInTheDocument();
  });
});
