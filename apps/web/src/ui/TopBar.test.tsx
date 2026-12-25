import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TopBar } from './TopBar';
import { metaText } from '../test/meta-text';

describe('TopBar', () => {
  it('keeps the full subtitle for screen readers and hides the short one', () => {
    render(
      <TopBar
        title="Minha fila"
        subtitle="Obras · 13 ocorrências aguardando ação · 2 atrasadas"
        subtitleShort="2 atrasadas"
      />,
    );
    expect(
      screen.getByText(metaText('Obras · 13 ocorrências aguardando ação · 2 atrasadas')),
    ).toBeTruthy();
    // A versão curta fica escondida do leitor de tela (a inteira já diz o mesmo).
    expect(
      screen
        .getAllByText('2 atrasadas')
        .find((element) => element.getAttribute('aria-hidden') === 'true'),
    ).toBeTruthy();
  });

  it('celular baixo: subtítulo com " · " ganha a linha curta em texto corrido; CardMeta não', () => {
    const { unmount } = render(
      <TopBar title="Mapa" subtitle="15 ocorrências abertas · todo o período" />,
    );
    // A cópia em frase corrida (uma reticência só) fica escondida do leitor de tela.
    expect(
      screen
        .getAllByText('15 ocorrências abertas · todo o período')
        .every((element) => element.getAttribute('aria-hidden') === 'true'),
    ).toBe(true);
    expect(
      screen.getByText(metaText('15 ocorrências abertas · todo o período')),
    ).toBeInTheDocument();
    unmount();
    render(<TopBar title="Roteiro" subtitle={<span>Equipe · prazo</span>} />);
    expect(document.querySelector('[aria-hidden="true"]')).toBeNull();
  });

  it('renders the subtitle as plain text without a short version', () => {
    render(<TopBar title="Triagem" subtitle="3 ocorrências novas" />);
    const subtitle = screen.getByText('3 ocorrências novas');
    expect(subtitle.tagName).toBe('P');
  });
});
