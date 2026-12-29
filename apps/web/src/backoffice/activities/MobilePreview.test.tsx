import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { emptyFormDefinition, newField } from './catalog-rules';
import { MobilePreview } from './MobilePreview';

const problems = [
  { key: 'a', name: 'Buraco' },
  { key: 'b', name: 'Cratera' },
];

function preview(props: Partial<Parameters<typeof MobilePreview>[0]> = {}) {
  render(
    <MobilePreview
      name="Tapa-buraco"
      icon="construction"
      iconGroup="infrastructure"
      problems={problems}
      allowOther
      mode="request"
      form={emptyFormDefinition()}
      {...props}
    />,
  );
  return within(screen.getByRole('region', { name: 'Pré-visualização no celular' }));
}

describe('MobilePreview', () => {
  it('o select tem os problemas na ordem e o "Outro" no fim', () => {
    const phone = preview();
    const select = phone.getByRole('combobox', { name: /Qual é o problema/ });
    expect(
      within(select)
        .getAllByRole('option')
        .map((option) => option.textContent),
    ).toEqual(['Escolha', 'Buraco', 'Cratera', 'Outro']);
    expect(phone.getByText('Para enviar, falta: o problema.')).toBeVisible();
  });

  it('com um problema só e sem "Outro", ele já vem marcado', () => {
    const phone = preview({ problems: [problems[0]!], allowOther: false });
    expect(phone.getByRole('combobox', { name: /Qual é o problema/ })).toHaveValue('a');
    expect(phone.getByText('Pronto para enviar.')).toBeVisible();
  });

  it('"Outro" mostra a observação e a torna obrigatória', async () => {
    const user = userEvent.setup();
    const form = { ...emptyFormDefinition(), description: { mode: 'hidden' as const } };
    const phone = preview({ form });
    expect(phone.queryByLabelText(/Observação/)).not.toBeInTheDocument();
    await user.selectOptions(phone.getByRole('combobox', { name: /Qual é o problema/ }), 'other');
    expect(phone.getByLabelText(/Observação/)).toBeVisible();
    expect(phone.getByText('Para enviar, falta: a observação.')).toBeVisible();
  });

  it('mostra cada tipo de campo, os links e o anonimato', () => {
    const fields = (['yes_no', 'text', 'number', 'select', 'checkbox', 'link'] as const).map(
      (type) => {
        const field = newField(type);
        const label = {
          yes_no: 'Há risco?',
          text: 'Referência',
          number: 'Postes',
          select: 'Tamanho',
          checkbox: 'Li as regras',
          link: 'Emitir segunda via',
        }[type];
        return field.type === 'select'
          ? {
              ...field,
              label,
              options: [
                { ...field.options[0]!, label: 'Pequeno' },
                { ...field.options[1]!, label: 'Grande' },
              ],
            }
          : field.type === 'number'
            ? { ...field, label, unit: 'unidades' }
            : { ...field, label };
      },
    );
    const phone = preview({ form: { ...emptyFormDefinition(), allowAnonymous: true, fields } });
    expect(phone.getByRole('group', { name: /Há risco\?/ })).toBeVisible();
    expect(phone.getByRole('radio', { name: 'Sim' })).toBeVisible();
    expect(phone.getByLabelText(/Referência/)).toBeVisible();
    expect(phone.getByLabelText(/Postes \(unidades\)/)).toBeVisible();
    expect(phone.getByRole('option', { name: 'Grande' })).toBeInTheDocument();
    expect(phone.getByRole('checkbox', { name: /Li as regras/ })).toBeVisible();
    expect(phone.getByText('Emitir segunda via')).toBeVisible();
    expect(phone.getByRole('checkbox', { name: 'Solicitar anonimato' })).toBeVisible();
  });

  it('"só link" mostra só os links, e avisa quando o formulário não tem nenhum', () => {
    const link = { ...newField('link'), label: 'Emitir guia' };
    const phone = preview({
      mode: 'link_only',
      form: { ...emptyFormDefinition(), fields: [link] },
    });
    expect(phone.getByText('Emitir guia')).toBeVisible();
    expect(phone.queryByRole('combobox')).not.toBeInTheDocument();
  });

  it('"só link" sem link avisa', () => {
    const phone = preview({ mode: 'link_only' });
    expect(phone.getByText(/não tem nenhum link/)).toBeVisible();
  });

  it('foto obrigatória entra no que falta', async () => {
    const user = userEvent.setup();
    const form = {
      ...emptyFormDefinition(),
      photos: { mode: 'required' as const, min: 1, max: 2 },
    };
    const phone = preview({ problems: [problems[0]!], allowOther: false, form });
    expect(phone.getByText('Para enviar, falta: foto.')).toBeVisible();
    await user.click(phone.getByRole('button', { name: 'Tirar mais uma foto' }));
    expect(phone.getByText('Pronto para enviar.')).toBeVisible();
  });
});
