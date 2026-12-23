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
  it('shows the four queues with their numbers and marks the open one', () => {
    render(
      <PanelValueContext.Provider
        value={{
          tenantId,
          context,
          counts: { stationQueue: 15, triage: 8, awaitingReview: 2, impeded: 0 },
          support: null,
        }}
      >
        <MemoryRouter initialEntries={['/revisao']}>
          <QueueTabs />
        </MemoryRouter>
      </PanelValueContext.Provider>,
    );
    const tabs = within(screen.getByRole('navigation', { name: 'Filas' })).getAllByRole('link');
    expect(tabs.map((tab) => [tab.getAttribute('href'), tab.textContent])).toEqual([
      ['/fila', 'Todas15'],
      ['/triagem', 'Triagem8'],
      ['/revisao', 'Revisão2'],
      // Zero não ganha número.
      ['/impedimentos', 'Impedimentos'],
    ]);
    expect(tabs[2]).toHaveAttribute('aria-current', 'page');
  });

  it('a chosen station puts its own number on Todas and keeps the others', () => {
    render(
      <PanelValueContext.Provider
        value={{
          tenantId,
          context,
          counts: { stationQueue: 15, triage: 8, awaitingReview: 2, impeded: 0 },
          support: null,
        }}
      >
        <MemoryRouter initialEntries={['/fila']}>
          <QueueTabs countsOverride={{ stationQueue: 2 }} />
        </MemoryRouter>
      </PanelValueContext.Provider>,
    );
    const tabs = within(screen.getByRole('navigation', { name: 'Filas' })).getAllByRole('link');
    expect(tabs.map((tab) => tab.textContent)).toEqual([
      'Todas2',
      'Triagem8',
      'Revisão2',
      'Impedimentos',
    ]);
  });
});
