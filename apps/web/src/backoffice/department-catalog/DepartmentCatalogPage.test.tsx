import { ApiError } from '@alocidadao/api-client';
import { screen, waitFor, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { DepartmentCatalogPage } from './DepartmentCatalogPage';
import { catalogEntry, renderWithBackoffice } from './test-helpers';
import { metaText } from '../../test/meta-text';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeDepartmentCatalog: vi.fn(),
    backofficeCreateCatalogEntry: vi.fn(),
    backofficeUpdateCatalogEntry: vi.fn(),
  },
}));

const context = vi.mocked(api.backofficeContext);
const listCatalog = vi.mocked(api.backofficeDepartmentCatalog);
const createEntry = vi.mocked(api.backofficeCreateCatalogEntry);
const updateEntry = vi.mocked(api.backofficeUpdateCatalogEntry);

const obras = catalogEntry('Obras', { tenantCount: 3, description: 'Pavimentação' });
const saude = catalogEntry('Saúde', { tenantCount: 1 });
const zeladoria = catalogEntry('Zeladoria', { origin: 'migration' });
const turismo = catalogEntry('Turismo', { active: false, origin: 'created' });

function asRole(platformRole: 'admin' | 'support') {
  context.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole });
}

beforeEach(() => {
  vi.resetAllMocks();
  asRole('admin');
  listCatalog.mockResolvedValue({ items: [obras, saude, zeladoria, turismo] });
});

describe('DepartmentCatalogPage', () => {
  it('suporte vê a lista com prefeituras e origem, sem nenhuma ação', async () => {
    asRole('support');
    renderWithBackoffice(<DepartmentCatalogPage />);
    expect(await screen.findByText('Obras')).toBeVisible();
    expect(screen.getByRole('heading', { name: 'Secretarias' })).toBeVisible();
    // Cada valor aparece duas vezes no DOM: na coluna e na linha de apoio do cartão do celular
    // (`cardMeta`); o CSS mostra um.
    expect(screen.getAllByText('3 prefeituras')).toHaveLength(2);
    expect(screen.getAllByText('1 prefeitura')).toHaveLength(2);
    const table = screen.getByRole('table');
    expect(within(table).getAllByText('Migração')).toHaveLength(2);
    expect(within(table).getAllByText('Lista base')).toHaveLength(4);
    expect(within(table).getAllByText('Inativa')).toHaveLength(2);
    expect(within(table).getAllByText('Nenhuma prefeitura')).toHaveLength(2);
    expect(screen.getByText(/Só o Admin da equipe altera o catálogo/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Nova secretaria' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ações de/ })).not.toBeInTheDocument();
  });

  it('o filtro por origem mostra só as que vieram da migração', async () => {
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await screen.findByText('Obras');
    await user.selectOptions(screen.getByRole('combobox', { name: 'Origem' }), 'migration');
    expect(screen.getByText('Zeladoria')).toBeVisible();
    expect(screen.queryByText('Obras')).not.toBeInTheDocument();
  });

  it('a busca acha pelo nome sem acento e o subtítulo conta o que está à vista', async () => {
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await screen.findByText('Obras');
    expect(screen.getByText(metaText('4 no catálogo · 3 ativas'))).toBeVisible();
    await user.type(screen.getByRole('searchbox', { name: 'Buscar secretaria' }), 'saude');
    await waitFor(() => expect(screen.queryByText('Obras')).not.toBeInTheDocument());
    expect(screen.getByText('Saúde')).toBeVisible();
    expect(screen.getByText('1 de 4 no catálogo')).toBeVisible();
    await user.clear(screen.getByRole('searchbox', { name: 'Buscar secretaria' }));
    await user.type(screen.getByRole('searchbox', { name: 'Buscar secretaria' }), 'xyz');
    expect(await screen.findByText('Nenhuma secretaria com “xyz”.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Limpar busca' }));
    expect(await screen.findByText('Obras')).toBeVisible();
    expect(screen.getByRole('searchbox', { name: 'Buscar secretaria' })).toHaveValue('');
  });

  it('Admin cria uma secretaria no catálogo', async () => {
    createEntry.mockResolvedValue(catalogEntry('Cultura', { origin: 'created' }));
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Nova secretaria' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova secretaria no catálogo' });
    const save = within(dialog).getByRole('button', { name: 'Salvar' });
    expect(save).toBeDisabled();
    await user.type(within(dialog).getByLabelText('Nome da secretaria'), '  Cultura ');
    await user.click(save);
    expect(createEntry).toHaveBeenCalledWith({ name: 'Cultura', description: null });
    expect(await screen.findByText('Secretaria criada no catálogo.')).toBeVisible();
    expect(listCatalog).toHaveBeenCalledTimes(2);
  });

  it('renomear avisa quantas prefeituras mudam e envia só o que mudou', async () => {
    updateEntry.mockResolvedValue({ ...obras, name: 'Obras Públicas' });
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Ações de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar secretaria do catálogo' });
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toBeDisabled();
    const name = within(dialog).getByLabelText('Nome da secretaria');
    await user.clear(name);
    await user.type(name, 'Obras Públicas');
    expect(
      within(dialog).getByText('O novo nome vale para as 3 prefeituras que usam esta secretaria.'),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(updateEntry).toHaveBeenCalledWith(obras.id, { name: 'Obras Públicas' });
  });

  it.each([
    ['catalog_name_taken', 'Já existe uma secretaria com este nome no catálogo.'],
    [
      'department_name_taken',
      'Uma prefeitura que usa esta secretaria já tem outra com este nome (a central). Escolha outro nome.',
    ],
    [
      'reserved_name',
      '“Prefeitura” é o nome da secretaria central, que cada prefeitura já tem e fica fora do catálogo.',
    ],
  ])('a recusa %s aparece sob o nome', async (code, message) => {
    updateEntry.mockRejectedValue(new ApiError(409, { code }));
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Ações de Saúde' }));
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog');
    const name = within(dialog).getByLabelText('Nome da secretaria');
    await user.type(name, ' Pública');
    await user.click(within(dialog).getByRole('button', { name: 'Salvar' }));
    expect(await within(dialog).findByText(message)).toBeVisible();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(name).toHaveAccessibleDescription(expect.stringContaining(message));
  });

  it('desativar em uso diz quantas prefeituras ainda usam; reativar a inativa', async () => {
    updateEntry.mockRejectedValueOnce(new ApiError(409, { code: 'catalog_in_use' }));
    updateEntry.mockResolvedValueOnce({ ...turismo, active: true });
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Ações de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desativar' }));
    expect(updateEntry).toHaveBeenCalledWith(obras.id, { active: false });
    expect(
      await screen.findByText(
        'Não dá para desativar: 3 prefeituras ainda usam esta secretaria. Desligue-a dessas prefeituras antes.',
      ),
    ).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Ações de Turismo' }));
    await user.click(screen.getByRole('menuitem', { name: 'Reativar' }));
    expect(updateEntry).toHaveBeenLastCalledWith(turismo.id, { active: true });
    expect(await screen.findByText('Turismo reativada no catálogo.')).toBeVisible();
  });

  it('mudar só a descrição avisa que vale só no catálogo', async () => {
    updateEntry.mockResolvedValue({ ...obras, description: 'Ruas' });
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Ações de Obras' }));
    await user.click(screen.getByRole('menuitem', { name: 'Editar' }));
    const dialog = await screen.findByRole('dialog');
    const description = within(dialog).getByLabelText('Descrição geral');
    await user.clear(description);
    await user.type(description, 'Ruas');
    const effect = within(dialog).getByText(
      'A descrição geral muda só no catálogo; cada prefeitura mantém a sua.',
    );
    expect(effect).toHaveAttribute('aria-live', 'polite');
    const save = within(dialog).getByRole('button', { name: 'Salvar' });
    expect(save).toHaveAccessibleDescription(effect.textContent!);
    await user.click(save);
    expect(updateEntry).toHaveBeenCalledWith(obras.id, { description: 'Ruas' });
  });

  it('nome curto diz o que falta; sair com texto pergunta antes de descartar', async () => {
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Nova secretaria' }));
    const dialog = await screen.findByRole('dialog', { name: 'Nova secretaria no catálogo' });
    const missing = 'Escreva o nome da secretaria.';
    const short = 'Escreva pelo menos 2 letras.';
    expect(within(dialog).getByText(missing)).toBeVisible();
    // Só vazio é o próximo passo, em cinza.
    expect(within(dialog).getByText(missing).className).toMatch(/quiet/);
    expect(within(dialog).getByRole('button', { name: 'Salvar' })).toHaveAccessibleDescription(
      expect.stringContaining(missing),
    );
    await user.type(within(dialog).getByLabelText('Nome da secretaria'), 'C');
    expect(within(dialog).getByText(short)).toBeVisible();
    await user.type(within(dialog).getByLabelText('Nome da secretaria'), 'u');
    expect(within(dialog).queryByText(short)).not.toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(await screen.findByText('Descartar o que você escreveu?')).toBeVisible();
    expect(createEntry).not.toHaveBeenCalled();
  });

  it('entrada que sumiu: avisa e recarrega a lista', async () => {
    updateEntry.mockRejectedValue(new ApiError(409, { code: 'catalog_entry_not_found' }));
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    await user.click(await screen.findByRole('button', { name: 'Ações de Saúde' }));
    await user.click(screen.getByRole('menuitem', { name: 'Desativar' }));
    expect(
      await screen.findByText('Esta secretaria não está mais no catálogo. Recarregue a página.'),
    ).toBeVisible();
    await vi.waitFor(() => expect(listCatalog).toHaveBeenCalledTimes(2));
  });

  it('erro ao carregar oferece tentar de novo', async () => {
    listCatalog.mockRejectedValueOnce(new ApiError(500, {}));
    const { user } = renderWithBackoffice(<DepartmentCatalogPage />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Não foi possível carregar o catálogo de secretarias.',
    );
    await user.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText('Obras')).toBeVisible();
  });
});
