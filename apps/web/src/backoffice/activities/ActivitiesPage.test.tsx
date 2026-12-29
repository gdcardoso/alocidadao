import { ApiError } from '@alocidadao/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import { Route } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { ActivitiesPage } from './ActivitiesPage';
import { activity, formDetail, group, problem, renderAt } from './test-helpers';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeActivityGroups: vi.fn(),
    backofficeCreateActivityGroup: vi.fn(),
    backofficeUpdateActivityGroup: vi.fn(),
    backofficeProblems: vi.fn(),
    backofficeCreateProblem: vi.fn(),
    backofficeUpdateProblem: vi.fn(),
    backofficeForms: vi.fn(),
    backofficeActivities: vi.fn(),
    backofficeUpdateActivity: vi.fn(),
    backofficeUpdateForm: vi.fn(),
  },
}));

const mocked = vi.mocked(api);

const vias = group('Vias e Pavimentação', { activityCount: 2 });
const luz = group('Iluminação', { iconGroup: 'public_services' });
const buraco = problem('Buraco', {
  risk: true,
  activities: [
    { id: '00000000-0000-4000-8000-0000000000a1', name: 'Tapa-buraco' },
    { id: '00000000-0000-4000-8000-0000000000a2', name: 'Recapeamento' },
  ],
});
const lampada = problem('Lâmpada queimada');
const tapa = activity('Tapa-buraco', {
  groupId: vias.id,
  groupName: vias.name,
  zones: ['urban', 'rural'],
  problems: [{ id: buraco.id, name: buraco.name, risk: true }],
  releasedTenantCount: 2,
  openRequestCount: 14,
});
const poste = activity('Poste apagado', {
  groupId: luz.id,
  groupName: luz.name,
  icon: 'lightbulb',
  zones: ['rural'],
});
const padrao = formDetail('Formulário padrão', { isDefault: true, activityCount: 30 });
const tributos = formDetail('Tributos', { activityCount: 1 });

function asRole(platformRole: 'admin' | 'support') {
  mocked.backofficeContext.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole });
}

function renderPage(path = '/backoffice/atividades') {
  return renderAt(path, <Route path="/backoffice/atividades" element={<ActivitiesPage />} />);
}

const refusal = (status: number, body: unknown) => new ApiError(status, body);

beforeEach(() => {
  vi.resetAllMocks();
  asRole('admin');
  mocked.backofficeActivityGroups.mockResolvedValue({ items: [vias, luz] });
  mocked.backofficeProblems.mockResolvedValue({ items: [buraco, lampada] });
  mocked.backofficeForms.mockResolvedValue({ items: [padrao, tributos] });
  mocked.backofficeActivities.mockResolvedValue({ items: [tapa, poste] });
});

describe('ActivitiesPage', () => {
  it('suporte vê as quatro abas e a lista, sem nenhuma ação', async () => {
    asRole('support');
    renderPage();
    expect(await screen.findAllByText('Tapa-buraco')).not.toHaveLength(0);
    const tabs = screen.getByRole('navigation', { name: 'Catálogo' });
    expect(
      within(tabs)
        .getAllByRole('link')
        .map((link) => link.textContent),
    ).toEqual(['Atividades', 'Problemas', 'Formulários', 'Categorias internas']);
    expect(within(tabs).getByRole('link', { name: 'Atividades' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    expect(await screen.findByText('Só o Admin da equipe altera o catálogo.')).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova atividade' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ações de/ })).not.toBeInTheDocument();
  });

  it('a lista mostra zona, categoria e liberação, e filtra por zona e categoria', async () => {
    const { user } = renderPage();
    const table = await screen.findByRole('table');
    expect(within(table).getByRole('link', { name: 'Tapa-buraco' })).toHaveAttribute(
      'href',
      `/backoffice/atividades/${tapa.id}`,
    );
    expect(within(table).getAllByText('2 prefeituras')).not.toHaveLength(0);
    await user.selectOptions(screen.getByRole('combobox', { name: 'Zona' }), 'urban');
    expect(screen.queryByRole('link', { name: 'Poste apagado' })).not.toBeInTheDocument();
    await user.selectOptions(screen.getByRole('combobox', { name: 'Zona' }), '');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Categoria' }), luz.id);
    expect(screen.getByText('Poste apagado')).toBeVisible();
    expect(screen.queryByRole('link', { name: 'Tapa-buraco' })).not.toBeInTheDocument();
  });

  it('excluir uma atividade diz em quantas prefeituras está e com quantas abertas', async () => {
    mocked.backofficeUpdateActivity.mockResolvedValue({ ...tapa, active: false });
    const { user } = renderPage();
    await screen.findByRole('table');
    await user.click(screen.getByRole('button', { name: 'Ações de Tapa-buraco' }));
    await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
    const dialog = screen.getByRole('dialog', { name: 'Excluir a atividade “Tapa-buraco”?' });
    expect(
      within(dialog).getByText(/liberada em 2 prefeituras, com 14 solicitações abertas/),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
    await waitFor(() =>
      expect(mocked.backofficeUpdateActivity).toHaveBeenCalledWith(tapa.id, { active: false }),
    );
    expect(await screen.findByText(/Tapa-buraco excluída/)).toBeVisible();
  });

  it('"Mostrar excluídos" pede os excluídos e "Restaurar" traz de volta', async () => {
    const velha = activity('Calçada antiga', { active: false });
    mocked.backofficeActivities.mockImplementation(async (params) =>
      params?.includeInactive === 'true' ? { items: [tapa, velha] } : { items: [tapa] },
    );
    mocked.backofficeUpdateActivity.mockResolvedValue({ ...velha, active: true });
    const { user } = renderPage();
    await screen.findByRole('table');
    expect(screen.queryByText('Calçada antiga')).not.toBeInTheDocument();
    await user.click(screen.getByRole('checkbox', { name: 'Mostrar excluídos' }));
    expect(await screen.findAllByText('Calçada antiga')).not.toHaveLength(0);
    expect(screen.getAllByText('Excluída')).not.toHaveLength(0);
    await user.click(screen.getByRole('button', { name: 'Ações de Calçada antiga' }));
    await user.click(screen.getByRole('menuitem', { name: 'Restaurar' }));
    await waitFor(() =>
      expect(mocked.backofficeUpdateActivity).toHaveBeenCalledWith(velha.id, { active: true }),
    );
  });

  it('"Nova atividade" abre o editor', async () => {
    const { user } = renderPage();
    await user.click(await screen.findByRole('button', { name: 'Nova atividade' }));
    expect(screen.getByTestId('where')).toHaveTextContent('/backoffice/atividades/nova');
  });

  describe('Problemas', () => {
    it('mostra o risco em texto e onde o problema é usado', async () => {
      renderPage('/backoffice/atividades?aba=problemas');
      const table = await screen.findByRole('table');
      expect(within(table).getAllByText('Risco')).not.toHaveLength(0);
      expect(within(table).getAllByText('Não')).not.toHaveLength(0);
      expect(within(table).getByText('Tapa-buraco, Recapeamento')).toBeVisible();
      expect(within(table).getAllByText('Nenhuma atividade')).not.toHaveLength(0);
    });

    it('cria um problema com risco', async () => {
      mocked.backofficeCreateProblem.mockResolvedValue(problem('Cratera', { risk: true }));
      const { user } = renderPage('/backoffice/atividades?aba=problemas');
      await user.click(await screen.findByRole('button', { name: 'Novo problema' }));
      const dialog = screen.getByRole('dialog', { name: 'Novo problema' });
      await user.type(within(dialog).getByLabelText('Nome do problema'), 'Cratera');
      await user.click(within(dialog).getByRole('switch', { name: 'Indica risco' }));
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() =>
        expect(mocked.backofficeCreateProblem).toHaveBeenCalledWith({
          name: 'Cratera',
          risk: true,
        }),
      );
    });

    it('nome repetido aparece sob o campo', async () => {
      mocked.backofficeCreateProblem.mockRejectedValue(
        refusal(409, { code: 'name_taken', existing: { id: buraco.id, active: true } }),
      );
      const { user } = renderPage('/backoffice/atividades?aba=problemas');
      await user.click(await screen.findByRole('button', { name: 'Novo problema' }));
      const dialog = screen.getByRole('dialog', { name: 'Novo problema' });
      await user.type(within(dialog).getByLabelText('Nome do problema'), 'buraco');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      expect(
        await within(dialog).findByText('Já existe um problema com este nome no catálogo.'),
      ).toBeVisible();
    });

    it('excluir um problema em uso lista as atividades e, recusado, diz por quê', async () => {
      mocked.backofficeUpdateProblem.mockRejectedValue(
        refusal(409, {
          code: 'problem_last_of_activity',
          inUse: { activities: [{ id: tapa.id, name: 'Tapa-buraco' }] },
        }),
      );
      const { user } = renderPage('/backoffice/atividades?aba=problemas');
      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Ações de Buraco' }));
      await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
      const dialog = screen.getByRole('dialog', { name: 'Excluir o problema “Buraco”?' });
      expect(within(dialog).getByText('Usado em 2 atividades')).toBeVisible();
      expect(within(dialog).getByText('Recapeamento')).toBeVisible();
      await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
      expect(await within(dialog).findByRole('alert')).toHaveTextContent(
        /único problema de algumas atividades/,
      );
      expect(within(dialog).getByText('Atividades que impedem a exclusão')).toBeVisible();
      expect(within(dialog).getByRole('button', { name: 'Excluir' })).toBeDisabled();
    });
  });

  describe('Formulários', () => {
    it('lista com as atividades vinculadas; o padrão não tem "Excluir"', async () => {
      const { user } = renderPage('/backoffice/atividades?aba=formularios');
      const table = await screen.findByRole('table');
      expect(within(table).getByRole('link', { name: 'Tributos' })).toHaveAttribute(
        'href',
        `/backoffice/formularios/${tributos.id}`,
      );
      expect(within(table).getAllByText('30 atividades')).not.toHaveLength(0);
      await user.click(screen.getByRole('button', { name: 'Ações de Formulário padrão' }));
      expect(screen.queryByRole('menuitem', { name: 'Excluir' })).not.toBeInTheDocument();
      expect(screen.getByRole('menuitem', { name: 'Editar' })).toBeVisible();
    });

    it('excluir um formulário em uso mostra as atividades da recusa', async () => {
      mocked.backofficeUpdateForm.mockRejectedValue(
        refusal(409, { code: 'in_use', inUse: { activities: [{ id: tapa.id, name: 'IPTU' }] } }),
      );
      const { user } = renderPage('/backoffice/atividades?aba=formularios');
      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Ações de Tributos' }));
      await user.click(screen.getByRole('menuitem', { name: 'Excluir' }));
      const dialog = screen.getByRole('dialog', { name: 'Excluir o formulário “Tributos”?' });
      await user.click(within(dialog).getByRole('button', { name: 'Excluir' }));
      expect(await within(dialog).findByText('IPTU')).toBeVisible();
    });
  });

  describe('Categorias internas', () => {
    it('lista com o número de atividades e cria uma nova com a cor', async () => {
      mocked.backofficeCreateActivityGroup.mockResolvedValue(group('Saúde'));
      const { user } = renderPage('/backoffice/atividades?aba=categorias');
      const table = await screen.findByRole('table');
      expect(within(table).getAllByText('2 atividades')).not.toHaveLength(0);
      await user.click(screen.getByRole('button', { name: 'Nova categoria' }));
      const dialog = screen.getByRole('dialog', { name: 'Nova categoria interna' });
      await user.type(within(dialog).getByLabelText('Nome da categoria'), 'Saúde');
      await user.selectOptions(within(dialog).getByLabelText('Cor dos ícones'), 'environment');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() =>
        expect(mocked.backofficeCreateActivityGroup).toHaveBeenCalledWith({
          name: 'Saúde',
          iconGroup: 'environment',
        }),
      );
    });

    it('edita o nome de uma categoria', async () => {
      mocked.backofficeUpdateActivityGroup.mockResolvedValue({ ...vias, name: 'Vias' });
      const { user } = renderPage('/backoffice/atividades?aba=categorias');
      await screen.findByRole('table');
      await user.click(screen.getByRole('button', { name: 'Ações de Vias e Pavimentação' }));
      await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
      const dialog = screen.getByRole('dialog', { name: 'Editar categoria interna' });
      const input = within(dialog).getByLabelText('Nome da categoria');
      await user.clear(input);
      await user.type(input, 'Vias');
      await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
      await waitFor(() =>
        expect(mocked.backofficeUpdateActivityGroup).toHaveBeenCalledWith(vias.id, {
          name: 'Vias',
        }),
      );
    });
  });
});
