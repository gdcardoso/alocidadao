import type { PanelContext } from '@alocidadao/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { QueueTabs } from './QueueTabs';
import { PanelValueContext } from './use-panel';

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura Teste', status: 'active', bounds: null },
  user: { id: '55555555-5555-4555-8555-555555555555', name: 'Ana Gestora' },
  role: 'manager',
  departments: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Obras' }],
};

describe('queue tabs', () => {
  it('shows the five queues with their numbers and marks the open one', () => {
    render(
      <PanelValueContext.Provider
        value={{
          tenantId,
          context,
          counts: { stationQueue: 15, triage: 8, awaitingReview: 2, impeded: 0, utilityPending: 3 },
          support: null,
        }}
      >
        <MemoryRouter initialEntries={['/revisao']}>
          <QueueTabs />
        </MemoryRouter>
      </PanelValueContext.Provider>,
    );
    const nav = within(screen.getByRole('navigation', { name: 'Filas' }));
    const tabs = nav.getAllByRole('link');
    expect(tabs.map((tab) => tab.getAttribute('href'))).toEqual([
      '/fila',
      '/triagem',
      '/revisao',
      '/impedimentos',
      '/concessionaria',
    ]);
    // O leitor de tela ouve o nome e o que o número conta; zero não ganha número.
    for (const name of [
      'Todas, 15 ocorrências',
      'Triagem, 8 ocorrências',
      'Revisão, 2 atividades',
      'Impedimentos',
      'Concessionária, 3 ocorrências',
    ]) {
      expect(nav.getByRole('link', { name })).toBeInTheDocument();
    }
    expect(tabs[2]).toHaveAttribute('aria-current', 'page');
    // O ícone de cada aba é o mesmo do aviso do sino que leva a ela.
    expect(tabs.map((tab) => tab.querySelector('svg')?.getAttribute('class'))).toEqual([
      expect.stringContaining('lucide-layers'),
      expect.stringContaining('lucide-inbox'),
      expect.stringContaining('lucide-clipboard-check'),
      expect.stringContaining('lucide-octagon-alert'),
      expect.stringContaining('lucide-building-2'),
    ]);
  });

  it('a chosen station puts its own number on Todas and keeps the others', () => {
    render(
      <PanelValueContext.Provider
        value={{
          tenantId,
          context,
          counts: { stationQueue: 15, triage: 8, awaitingReview: 2, impeded: 0, utilityPending: 3 },
          support: null,
        }}
      >
        <MemoryRouter initialEntries={['/fila']}>
          <QueueTabs countsOverride={{ stationQueue: 2 }} />
        </MemoryRouter>
      </PanelValueContext.Provider>,
    );
    const nav = within(screen.getByRole('navigation', { name: 'Filas' }));
    expect(nav.getByRole('link', { name: 'Todas, 2 ocorrências' })).toBeInTheDocument();
    expect(nav.getByRole('link', { name: 'Triagem, 8 ocorrências' })).toBeInTheDocument();
  });
});
