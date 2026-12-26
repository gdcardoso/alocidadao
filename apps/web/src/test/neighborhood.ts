import { NO_NEIGHBORHOOD } from '@alocidadao/shared';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';

/** Abre o filtro "Bairro" (com busca, A291) e devolve os nomes das opções, fechando depois. */
export async function neighborhoodOptions(): Promise<string[]> {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Bairro:/ }));
  const list = screen.getByRole('listbox', { name: 'Bairro' });
  const names = within(list)
    .getAllByRole('option')
    .map((option) => option.textContent ?? '');
  await user.keyboard('{Escape}');
  return names;
}

/** Escolhe um bairro no filtro pelo nome (ou pelo valor `NO_NEIGHBORHOOD`). */
export async function pickNeighborhood(name: string): Promise<void> {
  const user = userEvent.setup();
  await user.click(await screen.findByRole('button', { name: /^Bairro:/ }));
  const label = name === NO_NEIGHBORHOOD ? 'Sem bairro' : name;
  await user.click(
    within(screen.getByRole('listbox', { name: 'Bairro' })).getByRole('option', { name: label }),
  );
}
