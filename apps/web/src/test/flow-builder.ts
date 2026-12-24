/** Helpers de teste das páginas que usam o montador de fluxo: abrem os itens pelo índice. */
import { screen, waitFor, within } from '@testing-library/react';
import { expect } from 'vitest';
import type userEvent from '@testing-library/user-event';

type User = ReturnType<typeof userEvent.setup>;

/** Nome acessível que começa pelo texto dado (com os caracteres especiais escapados). */
export function startsWith(name: string) {
  return new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
}

/** Linha do índice do montador pelo começo do texto (nome da etapa ou rótulo da transição). */
export function indexRow(name: string) {
  const row = screen
    .getAllByRole('button', { name: startsWith(name) })
    .find((button) => button.hasAttribute('data-index-uid'));
  if (!row) throw new Error(`linha "${name}" não encontrada no índice`);
  return row;
}

/** Painel do item aberto (a `section` do título focável). */
export function panel() {
  const title = document.querySelector('[data-panel-title]');
  if (!title) throw new Error('nenhum item aberto no painel');
  return title.closest('section') as HTMLElement;
}

/** Abre a etapa ou a transição pelo índice e devolve o painel. */
export async function openItem(user: User, name: string) {
  await screen.findAllByRole('button', { name: startsWith(name) });
  await user.click(indexRow(name));
  return panel();
}

/** "+ Saída para…" da etapa `from`: cria a transição até a etapa `to` (texto da opção). */
export async function createExit(user: User, from: string, to: string) {
  const step = await openItem(user, from);
  const exits = within(step).getByRole('group', { name: 'Saídas' });
  await user.click(within(exits).getByRole('button', { name: 'Saída para…' }));
  await user.selectOptions(within(exits).getByLabelText('Saída para'), to);
  await user.click(within(exits).getByRole('button', { name: 'Criar saída' }));
  return panel();
}

/** Foca o elemento (como o Tab faria) e aperta Enter. */
async function press(user: User, element: HTMLElement) {
  element.focus();
  await user.keyboard('{Enter}');
}

/** A caixa da etapa no diagrama; sem diagrama (mock da página), a linha do índice. */
function stepButton(name: RegExp) {
  const buttons = screen.getAllByRole('button', { name });
  const button =
    buttons.find((element) => element.closest('.react-flow')) ??
    buttons.find((element) => element.hasAttribute('data-index-uid'));
  if (!button) throw new Error(`etapa ${name} não encontrada`);
  return button;
}

/**
 * Roteiro só pelo teclado (critério da 6.0): cria duas etapas, duplica, liga por "Saída para…",
 * remove a transição e a cópia, conferindo onde o foco fica depois de cada passo.
 * `fields` traz os rótulos dos campos de nome da etapa e de rótulo da transição na página.
 */
export async function keyboardFlowScript(
  user: User,
  fields: { stepName: string; transitionLabel: string },
) {
  const { stepName: nameLabel, transitionLabel: labelLabel } = fields;
  // Com o diagrama, "+ Etapa" fica na barra dele; sem, no índice. Os dois têm `data-add-step`.
  await screen.findAllByRole('button', { name: 'Adicionar etapa' });
  const add = document.querySelector<HTMLElement>('[data-add-step]')!;

  // "+ Etapa": o foco vai ao nome, e digitar não o tira de lá.
  await press(user, add);
  let name = within(panel()).getByLabelText(nameLabel);
  expect(name).toHaveFocus();
  await user.clear(name);
  await user.keyboard('Vistoria');
  name = within(panel()).getByLabelText(nameLabel);
  expect(name).toHaveFocus();
  expect(name).toHaveValue('Vistoria');

  await press(user, add);
  name = within(panel()).getByLabelText(nameLabel);
  await user.clear(name);
  await user.keyboard('Parecer');
  expect(within(panel()).getByLabelText(nameLabel)).toHaveFocus();

  // Duplicar: o foco vai ao título do painel da cópia.
  await press(user, within(panel()).getByRole('button', { name: 'Duplicar' }));
  expect(within(panel()).getByRole('heading', { name: 'Parecer (cópia)' })).toHaveFocus();

  // "+ Saída para…": o seletor recebe o foco; criar leva ao rótulo da transição nova.
  const exits = within(panel()).getByRole('group', { name: 'Saídas' });
  await press(user, within(exits).getByRole('button', { name: 'Saída para…' }));
  const target = within(exits).getByLabelText('Saída para');
  expect(target).toHaveFocus();
  await user.selectOptions(target, 'Vistoria');
  await press(user, within(exits).getByRole('button', { name: 'Criar saída' }));
  const label = within(panel()).getByLabelText(labelLabel);
  expect(label).toHaveFocus();

  // Remover a transição: confirma pelo teclado e o foco volta à etapa de origem.
  await press(user, within(panel()).getByRole('button', { name: 'Remover' }));
  const dialog = screen.getByRole('dialog');
  await press(user, within(dialog).getByRole('button', { name: 'Remover transição' }));
  await waitFor(() => expect(stepButton(/^(Etapa )?Parecer \(cópia\)/)).toHaveFocus());

  // Enter na caixa reabre a cópia; remover a etapa leva o foco a "+ Etapa".
  await user.keyboard('{Enter}');
  expect(within(panel()).getByRole('heading', { name: 'Parecer (cópia)' })).toHaveFocus();
  await press(user, within(panel()).getByRole('button', { name: 'Remover' }));
  await press(
    user,
    within(screen.getByRole('dialog')).getByRole('button', { name: 'Remover etapa' }),
  );
  await waitFor(() => expect(add).toHaveFocus());
  expect(
    screen.queryByRole('button', { name: /^(Etapa )?Parecer \(cópia\)/ }),
  ).not.toBeInTheDocument();
}
