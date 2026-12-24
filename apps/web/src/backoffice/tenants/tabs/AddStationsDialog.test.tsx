import { ApiError } from '@alocidadao/api-client';
import type { CatalogEntry, StationRow } from '@alocidadao/shared';
import { screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../../api';
import { catalogEntry, renderWithBackoffice } from '../../department-catalog/test-helpers';
import { AddStationsDialog } from './AddStationsDialog';

vi.mock('../../../api', () => ({
  api: {
    backofficeDepartmentCatalog: vi.fn(),
    backofficeCreateStation: vi.fn(),
  },
}));

const listCatalog = vi.mocked(api.backofficeDepartmentCatalog);
const createStation = vi.mocked(api.backofficeCreateStation);

const tenantId = '11111111-1111-4111-8111-111111111111';
const obras = catalogEntry('Obras');
const saude = catalogEntry('Saúde');
const cultura = catalogEntry('Cultura');
const turismo = catalogEntry('Turismo', { active: false });

function row(entry: CatalogEntry): StationRow {
  return {
    id: entry.id.replace('8000', '9000'),
    name: entry.name,
    kind: 'regular',
    active: true,
    description: null,
    catalogId: entry.id,
    categoryCount: 0,
    activeCategoryCount: 0,
    teamCount: 0,
    managerCount: 0,
    publishedWorkflowCount: 0,
  };
}

function renderDialog(linked: ReadonlySet<string> = new Set([obras.id])) {
  const onClose = vi.fn();
  const view = renderWithBackoffice(
    <AddStationsDialog tenantId={tenantId} linkedCatalogIds={linked} onClose={onClose} />,
  );
  return { ...view, onClose };
}

beforeEach(() => {
  vi.resetAllMocks();
  listCatalog.mockResolvedValue({ items: [obras, saude, cultura, turismo] });
});

describe('AddStationsDialog', () => {
  it('lista só as não ligadas e liga várias de uma vez', async () => {
    createStation.mockResolvedValue({ items: [row(saude), row(cultura)] });
    const { user, onClose } = renderDialog();
    const dialog = await screen.findByRole('dialog', { name: 'Adicionar secretarias' });
    await within(dialog).findByRole('checkbox', { name: 'Saúde' });
    expect(within(dialog).queryByRole('checkbox', { name: 'Obras' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('checkbox', { name: 'Turismo' })).not.toBeInTheDocument();
    expect(within(dialog).getByText('Marque ao menos uma secretaria.')).toBeVisible();
    expect(within(dialog).getByRole('button', { name: 'Adicionar' })).toBeDisabled();

    await user.click(within(dialog).getByRole('checkbox', { name: 'Saúde' }));
    await user.click(within(dialog).getByRole('checkbox', { name: 'Cultura' }));
    expect(
      within(dialog).getByText(
        'As 2 secretarias marcadas ficam disponíveis para a prefeitura nas categorias, equipes, gestores e workflows.',
      ),
    ).toBeVisible();
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar 2' }));
    expect(createStation).toHaveBeenCalledWith(tenantId, { catalogIds: [saude.id, cultura.id] });
    expect(await screen.findByText('2 secretarias ligadas à prefeitura.')).toBeVisible();
    expect(onClose).toHaveBeenCalled();
  });

  it('quando a busca não acha, oferece criar uma nova com o texto buscado', async () => {
    createStation.mockResolvedValue({ items: [row(catalogEntry('Zeladoria'))] });
    const { user } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    await user.type(await within(dialog).findByRole('searchbox'), 'Zeladoria');
    await user.click(
      within(dialog).getByRole('button', { name: 'Criar secretaria nova “Zeladoria”' }),
    );
    const createDialog = await screen.findByRole('dialog', { name: 'Criar secretaria nova' });
    const nameField = within(createDialog).getByLabelText('Nome da secretaria');
    expect(nameField).toHaveValue('Zeladoria');
    // O botão clicado saiu de cena: o foco vai para o nome, não se perde.
    expect(nameField).toHaveFocus();
    await user.click(within(createDialog).getByRole('button', { name: 'Criar e ligar' }));
    expect(createStation).toHaveBeenCalledWith(tenantId, { name: 'Zeladoria', description: null });
    expect(await screen.findByText('Zeladoria ligada à prefeitura.')).toBeVisible();
  });

  it('nome já no catálogo: oferece ligar a existente em vez de criar outra', async () => {
    createStation
      .mockRejectedValueOnce(
        new ApiError(409, { code: 'catalog_name_taken', catalogId: saude.id, catalogActive: true }),
      )
      .mockResolvedValueOnce({ items: [row(saude)] });
    const { user } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('checkbox', { name: 'Saúde' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar secretaria nova' }));
    const name = within(dialog).getByLabelText('Nome da secretaria');
    await user.type(name, 'saude');
    await user.click(within(dialog).getByRole('button', { name: 'Criar e ligar' }));
    expect(
      await within(dialog).findByText(
        '“Saúde” já existe no catálogo. Ligue a existente em vez de criar outra.',
      ),
    ).toBeVisible();
    expect(name).toHaveAttribute('aria-invalid', 'true');
    expect(within(dialog).getByRole('button', { name: 'Criar e ligar' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Ligar “Saúde”' }));
    expect(createStation).toHaveBeenLastCalledWith(tenantId, { catalogIds: [saude.id] });
  });

  it('nome de uma já ligada: explica e não oferece ligar; o nome da central é recusado', async () => {
    createStation
      .mockRejectedValueOnce(
        new ApiError(409, { code: 'catalog_name_taken', catalogId: obras.id, catalogActive: true }),
      )
      .mockRejectedValueOnce(new ApiError(409, { code: 'reserved_name' }));
    const { user } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('checkbox', { name: 'Saúde' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar secretaria nova' }));
    const name = within(dialog).getByLabelText('Nome da secretaria');
    expect(name).toHaveFocus();
    await user.type(name, 'Obras');
    await user.click(within(dialog).getByRole('button', { name: 'Criar e ligar' }));
    expect(
      await within(dialog).findByText(
        '“Obras” já existe no catálogo e já está ligada nesta prefeitura.',
      ),
    ).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: /^Ligar/ })).not.toBeInTheDocument();

    await user.clear(name);
    await user.type(name, 'Prefeitura');
    await user.click(within(dialog).getByRole('button', { name: 'Criar e ligar' }));
    expect(
      await within(dialog).findByText(
        '“Prefeitura” é o nome da secretaria central, que esta prefeitura já tem.',
      ),
    ).toBeVisible();
  });

  it('nome de uma desativada no catálogo: explica e não oferece ligar', async () => {
    createStation.mockRejectedValue(
      new ApiError(409, {
        code: 'catalog_name_taken',
        catalogId: turismo.id,
        catalogActive: false,
      }),
    );
    const { user } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByRole('checkbox', { name: 'Saúde' });
    await user.click(within(dialog).getByRole('button', { name: 'Criar secretaria nova' }));
    await user.type(within(dialog).getByLabelText('Nome da secretaria'), 'Turismo');
    await user.click(within(dialog).getByRole('button', { name: 'Criar e ligar' }));
    expect(await within(dialog).findByText(/está desativada. Reative-a/)).toBeVisible();
    expect(within(dialog).queryByRole('button', { name: /^Ligar/ })).not.toBeInTheDocument();
  });

  it('entrada desativada no meio do caminho: avisa, limpa e recarrega o catálogo', async () => {
    createStation.mockRejectedValue(new ApiError(409, { code: 'catalog_entry_inactive' }));
    const { user } = renderDialog();
    const dialog = await screen.findByRole('dialog');
    await user.click(await within(dialog).findByRole('checkbox', { name: 'Saúde' }));
    await user.click(within(dialog).getByRole('button', { name: 'Adicionar' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      'Uma das secretarias marcadas foi desativada ou saiu do catálogo.',
    );
    expect(within(dialog).getByRole('checkbox', { name: 'Saúde' })).not.toBeChecked();
    await vi.waitFor(() => expect(listCatalog).toHaveBeenCalledTimes(2));
  });
});
