import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { TopBar } from './TopBar';

describe('TopBar', () => {
  it('keeps the full subtitle for screen readers and hides the short one', () => {
    render(
      <TopBar
        title="Minha fila"
        subtitle="Obras · 13 ocorrências aguardando ação · 2 atrasadas"
        subtitleShort="2 atrasadas"
      />,
    );
    expect(screen.getByText('Obras · 13 ocorrências aguardando ação · 2 atrasadas')).toBeTruthy();
    expect(screen.getByText('2 atrasadas').getAttribute('aria-hidden')).toBe('true');
  });

  it('renders the subtitle as plain text without a short version', () => {
    render(<TopBar title="Triagem" subtitle="3 ocorrências novas" />);
    const subtitle = screen.getByText('3 ocorrências novas');
    expect(subtitle.tagName).toBe('P');
  });
});
