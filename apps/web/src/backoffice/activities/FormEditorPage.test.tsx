import { FORM_FIELD_TYPE_LABELS, FORM_FIELD_TYPES } from '@alocidadao/shared';
import { screen, waitFor, within } from '@testing-library/react';
import { Route } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { FormEditorPage } from './FormEditorPage';
import { formDetail, renderAt } from './test-helpers';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeForm: vi.fn(),
    backofficeCreateForm: vi.fn(),
    backofficeUpdateForm: vi.fn(),
  },
}));

const mocked = vi.mocked(api);
const buraco = formDetail('Buraco e pavimentação', { activityCount: 2 });

function asRole(platformRole: 'admin' | 'support') {
  mocked.backofficeContext.mockResolvedValue({ user: { id: 'u', name: 'Lucas' }, platformRole });
}

function renderEditor(path: string) {
  return renderAt(path, <Route path="/backoffice/formularios/:id" element={<FormEditorPage />} />);
}

const phone = () => within(screen.getByRole('region', { name: 'Pré-visualização no celular' }));

beforeEach(() => {
  vi.resetAllMocks();
  asRole('admin');
  mocked.backofficeForm.mockResolvedValue(buraco);
});

describe('FormEditorPage', () => {
  it('cria um formulário com um campo de cada tipo, visto na pré-visualização', async () => {
    mocked.backofficeCreateForm.mockImplementation(async (body) =>
      formDetail(body.name, { definition: body.definition }),
    );
    const { user } = renderEditor('/backoffice/formularios/novo');
    await user.type(await screen.findByLabelText('Nome do formulário'), 'Teste');
    for (const type of FORM_FIELD_TYPES) {
      await user.selectOptions(screen.getByLabelText('Tipo do campo'), type);
      await user.click(screen.getByRole('button', { name: 'Adicionar campo' }));
      const card = screen
        .getAllByRole('listitem')
        .filter((item) => item.textContent?.includes(FORM_FIELD_TYPE_LABELS[type]))
        .at(-1)!;
      const label = within(card).getAllByRole('textbox')[0]!;
      await user.type(label, `Campo ${type}`);
      if (type === 'select') {
        await user.type(within(card).getByLabelText('Opção 1'), 'Pequeno');
        await user.type(within(card).getByLabelText('Opção 2'), 'Grande');
      }
    }
    expect(phone().getByRole('group', { name: /Campo yes_no/ })).toBeVisible();
    expect(phone().getByLabelText(/Campo text/)).toBeVisible();
    expect(phone().getByLabelText(/Campo number/)).toBeVisible();
    expect(phone().getByRole('option', { name: 'Grande' })).toBeInTheDocument();
    expect(phone().getByRole('checkbox', { name: /Campo checkbox/ })).toBeVisible();
    expect(phone().getByText('Campo link')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Criar formulário' }));
    await waitFor(() => expect(mocked.backofficeCreateForm).toHaveBeenCalledTimes(1));
    const body = mocked.backofficeCreateForm.mock.calls[0]![0];
    expect(body.name).toBe('Teste');
    expect(body.definition.fields.map((field) => field.type)).toEqual([...FORM_FIELD_TYPES]);
    await waitFor(() =>
      expect(screen.getByTestId('where').textContent).toMatch(
        /^\/backoffice\/formularios\/[0-9a-f-]+$/,
      ),
    );
  });

  it('campo sem rótulo segura o envio e diz onde está', async () => {
    const { user } = renderEditor('/backoffice/formularios/novo');
    await user.type(await screen.findByLabelText('Nome do formulário'), 'Teste');
    await user.click(screen.getByRole('button', { name: 'Adicionar campo' }));
    await user.click(screen.getByRole('button', { name: 'Criar formulário' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Campo 1: escreva o rótulo.');
    expect(mocked.backofficeCreateForm).not.toHaveBeenCalled();
  });

  it('fotos: obrigatória pede mínimo; o máximo acompanha; oculta some do celular', async () => {
    const { user } = renderEditor('/backoffice/formularios/novo');
    const photos = await screen.findByLabelText('Fotos');
    await user.selectOptions(photos, 'required');
    await user.selectOptions(screen.getByLabelText('Mínimo'), '3');
    expect(screen.getByLabelText('Máximo')).toHaveValue('3');
    expect(phone().getByText('ao menos 3')).toBeVisible();
    await user.selectOptions(photos, 'hidden');
    expect(screen.queryByLabelText('Máximo')).not.toBeInTheDocument();
    expect(phone().queryByText(/Fotos/)).not.toBeInTheDocument();
  });

  it('formulário em uso lembra que a mudança vale para as próximas aberturas', async () => {
    mocked.backofficeUpdateForm.mockResolvedValue({ ...buraco, name: 'Buraco' });
    const { user } = renderEditor(`/backoffice/formularios/${buraco.id}`);
    expect(await screen.findByText(/vale só para as próximas aberturas/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Salvar' })).toBeDisabled();
    await user.click(screen.getByRole('switch', { name: 'Permitir anonimato' }));
    await user.click(screen.getByRole('button', { name: 'Salvar' }));
    await waitFor(() =>
      expect(mocked.backofficeUpdateForm).toHaveBeenCalledWith(buraco.id, {
        definition: { ...buraco.definition, allowAnonymous: true },
      }),
    );
  });

  it('suporte vê só para leitura', async () => {
    asRole('support');
    renderEditor(`/backoffice/formularios/${buraco.id}`);
    expect(await screen.findByLabelText('Nome do formulário')).toBeDisabled();
    expect(screen.getByLabelText('Fotos')).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Salvar' })).not.toBeInTheDocument();
  });
});
