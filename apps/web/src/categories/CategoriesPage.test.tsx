import type { CategoryRow, DepartmentRow } from '@alocidadao/shared';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../api';
import { renderAdminPage } from '../test/render-page';
import { CategoriesPage } from './CategoriesPage';
import { DepartmentsPage } from './DepartmentsPage';

vi.mock('../api', () => ({
  api: {
    panelCategories: vi.fn(),
    panelDepartments: vi.fn(),
  },
}));

const categories = vi.mocked(api.panelCategories);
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
    effectiveWorkflowName: 'Fluxo padrão',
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
  it('lista as categorias em ordem, só para leitura: secretaria, workflow, raio e "No app"', async () => {
    renderAdminPage(<CategoriesPage />, '/categorias');
    expect(await screen.findByRole('heading', { name: 'Categorias', level: 1 })).toBeVisible();
    const rows = await screen.findAllByRole('row');
    expect(within(rows[1]!).getByText('Animal')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Limpeza Urbana')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('50 m')).toBeInTheDocument();
    expect(within(rows[1]!).getByText('Desligada')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Buraco na via')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Fluxo padrão')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('Aparece')).toBeInTheDocument();
    // Quem libera, desliga e edita é a equipe Alô Cidadão, no backoffice.
    expect(screen.queryByRole('switch')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Nova categoria' })).toBeNull();
  });

  it('atividade que não junta mostra "Não junta" no raio', async () => {
    categories.mockResolvedValueOnce({ items: [category({ clusterRadiusM: 0 })] });
    renderAdminPage(<CategoriesPage />, '/categorias');
    expect(await screen.findByText('Não junta')).toBeInTheDocument();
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
