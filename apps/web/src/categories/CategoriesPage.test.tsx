import { ApiError } from '@alocidadao/api-client';
import type { CategoryRow, DepartmentRow } from '@alocidadao/shared';
import { act, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { renderAdminPage, tenantId } from '../test/render-page';
import { UNDO_WINDOW_MS } from '../occurrence/use-occurrence-actions';
import { CategoriesPage } from './CategoriesPage';
import { DepartmentsPage } from './DepartmentsPage';

vi.mock('../api', () => ({
  api: {
    panelCategories: vi.fn(),
    panelCreateCategory: vi.fn(),
    panelUpdateCategory: vi.fn(),
    panelDepartments: vi.fn(),
  },
}));

const categories = vi.mocked(api.panelCategories);
const createCategory = vi.mocked(api.panelCreateCategory);
const updateCategory = vi.mocked(api.panelUpdateCategory);
const departments = vi.mocked(api.panelDepartments);

const deptObras = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const deptLimpeza = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';

function category(overrides: Partial<CategoryRow>): CategoryRow {
  return {
    id: 'a1111111-1111-4111-8111-111111111111',
    name: 'Buraco na via',
    icon: 'construction',
    iconGroup: 'infrastructure',
    departmentId: deptObras,
    departmentName: 'Obras',
    workflowId: null,
    workflowName: null,
    defaultDeadlineDays: 3,
    clusterRadiusM: 15,
    active: true,
    questions: [],
    ...overrides,
  };
}

const buraco = category({});
const animal = category({
  id: 'a2222222-2222-4222-8222-222222222222',
  name: 'Animal',
  icon: 'paw-print',
  iconGroup: 'public_services',
  departmentId: deptLimpeza,
  departmentName: 'Limpeza Urbana',
  defaultDeadlineDays: 1,
  clusterRadiusM: 50,
  active: false,
});

function dept(
  id: string,
  name: string,
  counts: [number, number, number],
  overrides: Partial<DepartmentRow> = {},
): DepartmentRow {
  return {
    id,
    name,
    kind: 'regular',
    active: true,
    description: null,
    categoryCount: counts[0],
    teamCount: counts[1],
    managerCount: counts[2],
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();
  categories.mockResolvedValue({ items: [buraco, animal] });
  departments.mockResolvedValue({
    items: [dept(deptObras, 'Obras', [1, 2, 1]), dept(deptLimpeza, 'Limpeza Urbana', [1, 0, 0])],
  });
});

describe('CategoriesPage', () => {
  it('categories are listed alphabetically and the switch sends active', async () => {
    updateCategory.mockResolvedValue({ ...animal, active: true });
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    expect(await screen.findByRole('heading', { name: 'Categorias', level: 1 })).toBeVisible();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Animal')).toBeInTheDocument();
    // O prazo vem da etapa do fluxo: a lista não mostra mais o "Prazo padrão" da categoria.
    expect(screen.queryByRole('columnheader', { name: 'Prazo padrão' })).not.toBeInTheDocument();
    expect(within(rows[1]!).getByText('50 m')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Buraco na via')).toBeInTheDocument();
    const off = screen.getByRole('switch', { name: 'Mostrar Animal no app' });
    expect(off).not.toBeChecked();
    expect(screen.getByRole('switch', { name: 'Mostrar Buraco na via no app' })).toBeChecked();
    vi.useFakeTimers({ shouldAdvanceTime: true });
    await user.click(off);
    // Muda o app do cidadão: espera o Desfazer antes de enviar.
    expect(screen.getByText('Animal vai aparecer no app.')).toBeInTheDocument();
    expect(updateCategory).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(UNDO_WINDOW_MS));
    expect(updateCategory).toHaveBeenCalledWith(tenantId, animal.id, { active: true });
    expect(await screen.findByText('Animal aparece no app.')).toBeInTheDocument();
    vi.useRealTimers();
  });

  it('undo keeps the category as it was in the app', async () => {
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    const on = await screen.findByRole('switch', { name: 'Mostrar Buraco na via no app' });
    await user.click(on);
    expect(screen.getByText('Buraco na via vai sair do app dos cidadãos.')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Desfazer' }));
    expect(screen.getByText('Nada mudou no app.')).toBeInTheDocument();
    expect(updateCategory).not.toHaveBeenCalled();
    expect(on).toBeChecked();
  });

  it('category editor creates with the defaults and shows the radius as read-only', async () => {
    createCategory.mockResolvedValue(category({ name: 'Semáforo' }));
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('button', { name: 'Nova categoria' }));
    const panel = await screen.findByRole('complementary', { name: 'Nova categoria' });
    expect(within(panel).getByLabelText('Ícone')).toHaveValue('circle-ellipsis');
    expect(within(panel).getByLabelText('Cor do ícone')).toHaveValue('public_services');
    expect(within(panel).queryByLabelText('Prazo padrão')).not.toBeInTheDocument();
    // O raio é do backoffice (#12): aparece como texto, sem campo, com o padrão de categoria nova.
    expect(within(panel).queryByLabelText('Raio para juntar relatos')).not.toBeInTheDocument();
    expect(within(panel).getByText('20 metros')).toBeInTheDocument();
    expect(
      within(panel).getByText(/Quem define o raio é a equipe Alô Cidadão/),
    ).toBeInTheDocument();
    await user.type(within(panel).getByLabelText('Nome no app'), 'Semáforo');
    await user.selectOptions(within(panel).getByLabelText('Secretaria responsável'), 'Obras');
    await user.selectOptions(within(panel).getByLabelText('Ícone'), 'Lâmpada');
    await user.click(within(panel).getByRole('button', { name: 'Salvar' }));
    expect(createCategory).toHaveBeenCalledWith(tenantId, {
      name: 'Semáforo',
      icon: 'lightbulb',
      iconGroup: 'public_services',
      departmentId: deptObras,
      defaultDeadlineDays: 7,
      active: true,
    });
    expect(await screen.findByText('Categoria criada.')).toBeInTheDocument();
  });

  it('clicking a row opens the editor with the title, shows the radius and saves only the changes', async () => {
    updateCategory.mockResolvedValue(buraco);
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('row', { name: 'Editar Buraco na via' }));
    const panel = await screen.findByRole('complementary', { name: 'Editar: Buraco na via' });
    expect(within(panel).getByLabelText('Nome no app')).toHaveValue('Buraco na via');
    expect(within(panel).getByText(`${buraco.clusterRadiusM} metros`)).toBeInTheDocument();
    const save = within(panel).getByRole('button', { name: 'Salvar' });
    expect(save).toBeDisabled();
    // Espaço na ponta não chega ao banco: ainda não há o que salvar.
    await user.type(within(panel).getByLabelText('Nome no app'), ' ');
    expect(save).toBeDisabled();
    await user.type(within(panel).getByLabelText('Nome no app'), 'grande');
    expect(save).toBeEnabled();
    await user.click(within(panel).getByRole('button', { name: 'Salvar' }));
    expect(updateCategory).toHaveBeenCalledWith(tenantId, buraco.id, {
      name: 'Buraco na via grande',
    });
    expect(await screen.findByText('Categoria salva.')).toBeInTheDocument();
  });

  it('o editor mostra as perguntas da abertura só para leitura e não as envia', async () => {
    const withQuestions = category({
      questions: [
        { id: 'b1111111-1111-4111-8111-111111111111', text: 'Está no meio da pista?', risk: true },
        { id: 'b2222222-2222-4222-8222-222222222222', text: 'Tem sinalização?', risk: false },
      ],
    });
    categories.mockResolvedValue({ items: [withQuestions, animal] });
    updateCategory.mockResolvedValue(withQuestions);
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('row', { name: 'Editar Buraco na via' }));
    const panel = await screen.findByRole('complementary', { name: 'Editar: Buraco na via' });
    const list = within(panel).getByRole('list', { name: 'Perguntas na abertura' });
    const items = within(list).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'Está no meio da pista? · Sim indica risco',
      'Tem sinalização?',
    ]);
    expect(within(panel).queryByRole('textbox', { name: /Está no meio/ })).toBeNull();
    expect(within(panel).getByText(/fale com a equipe Alô Cidadão/)).toBeInTheDocument();

    // Salvar outro campo não manda as perguntas (só a equipe Alô Cidadão as grava).
    await user.type(within(panel).getByLabelText('Nome no app'), ' grande');
    await user.click(within(panel).getByRole('button', { name: 'Salvar' }));
    expect(updateCategory).toHaveBeenCalledWith(tenantId, buraco.id, {
      name: 'Buraco na via grande',
    });
  });

  it('categoria sem perguntas diz que não há nenhuma; a nova não mostra a seção', async () => {
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('row', { name: 'Editar Buraco na via' }));
    const panel = await screen.findByRole('complementary', { name: 'Editar: Buraco na via' });
    expect(within(panel).getByText('Nenhuma pergunta nesta categoria.')).toBeInTheDocument();
    await user.click(within(panel).getByRole('button', { name: 'Cancelar' }));
    await user.click(screen.getByRole('button', { name: 'Nova categoria' }));
    const fresh = await screen.findByRole('complementary', { name: 'Nova categoria' });
    expect(within(fresh).queryByText('Perguntas na abertura')).toBeNull();
  });

  it('unsaved changes ask before being discarded, on close and on another row', async () => {
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('row', { name: 'Editar Buraco na via' }));
    const panel = await screen.findByRole('complementary', { name: 'Editar: Buraco na via' });
    const field = within(panel).getByLabelText('Nome no app');
    await user.type(field, ' grande');

    await user.click(within(panel).getByRole('button', { name: 'Fechar' }));
    const dialog = screen.getByRole('dialog', { name: 'Descartar as mudanças?' });
    await user.click(within(dialog).getByRole('button', { name: 'Cancelar' }));
    expect(field).toHaveValue('Buraco na via grande');

    const other = screen
      .getAllByRole('row', { name: /^Editar / })
      .find((row) => row.getAttribute('aria-label') !== 'Editar Buraco na via');
    await user.click(other!);
    await user.click(
      within(screen.getByRole('dialog', { name: 'Descartar as mudanças?' })).getByRole('button', {
        name: 'Descartar',
      }),
    );
    expect(
      screen.queryByRole('complementary', { name: 'Editar: Buraco na via' }),
    ).not.toBeInTheDocument();
  });

  it('closing without changes does not ask', async () => {
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('row', { name: 'Editar Buraco na via' }));
    const panel = await screen.findByRole('complementary', { name: 'Editar: Buraco na via' });
    await user.click(within(panel).getByRole('button', { name: 'Fechar' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it('repeated category name shows the field error', async () => {
    createCategory.mockRejectedValue(new ApiError(409, { code: 'category_name_taken' }));
    const user = renderAdminPage(<CategoriesPage />, '/categorias');
    await user.click(await screen.findByRole('button', { name: 'Nova categoria' }));
    const panel = await screen.findByRole('complementary', { name: 'Nova categoria' });
    await user.type(within(panel).getByLabelText('Nome no app'), 'Animal');
    await user.selectOptions(within(panel).getByLabelText('Secretaria responsável'), 'Obras');
    await user.click(within(panel).getByRole('button', { name: 'Salvar' }));
    expect(
      await within(panel).findByText('Já existe uma categoria com este nome.'),
    ).toBeInTheDocument();
  });
});

describe('DepartmentsPage', () => {
  it('departments tab is read-only and shows central badge and counts', async () => {
    departments.mockResolvedValueOnce({
      items: [
        dept(deptObras, 'Obras', [1, 2, 1], { description: 'Manutenção viária' }),
        dept(deptLimpeza, 'Prefeitura', [1, 0, 0], { kind: 'central' }),
      ],
    });
    renderAdminPage(<DepartmentsPage />, '/categorias/setores');
    const rows = await screen.findAllByRole('row');
    // Central aparece primeiro, depois ordem alfabética.
    expect(within(rows[1]!).getByText('Prefeitura')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Central')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Obras')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Manutenção viária')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nova secretaria' })).not.toBeInTheDocument();
  });
});
