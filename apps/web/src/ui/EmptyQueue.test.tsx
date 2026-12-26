import type { PanelContext, PanelCounts } from '@alocidadao/shared';
import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it } from 'vitest';
import { PanelValueContext } from '../shell/use-panel';
import { EmptyQueue } from './EmptyQueue';

const tenantId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const context: PanelContext = {
  tenant: { id: tenantId, displayName: 'Prefeitura Teste', status: 'active', bounds: null },
  user: { id: '55555555-5555-4555-8555-555555555555', name: 'Ana Gestora' },
  role: 'manager',
  departments: [{ id: '22222222-2222-4222-8222-222222222222', name: 'Obras' }],
};

function renderEmpty(counts: PanelCounts | undefined) {
  render(
    <PanelValueContext.Provider value={{ tenantId, context, counts, support: null }}>
      <MemoryRouter>
        <EmptyQueue current="triage" text="Nenhuma ocorrência nova." />
      </MemoryRouter>
    </PanelValueContext.Provider>,
  );
}

describe('empty queue', () => {
  it('points to the other queues that still have work', () => {
    renderEmpty({ triage: 0, awaitingReview: 2, impeded: 0, stationQueue: 5, utilityPending: 0 });
    // Com trabalho em outra fila, não é "Tudo em dia".
    expect(screen.getByRole('heading', { name: 'Nada nesta fila' })).toBeInTheDocument();
    expect(screen.queryByText('Tudo em dia')).toBeNull();
    const links = within(screen.getByRole('list')).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual(['/fila', '/revisao']);
    expect(links[1]).toHaveTextContent('Aguardando revisão2');
  });

  it('does not suggest the utility pending tab: it is waiting, not work to do (#14)', () => {
    renderEmpty({ triage: 0, awaitingReview: 0, impeded: 0, stationQueue: 0, utilityPending: 4 });
    expect(screen.queryByText('Ainda tem trabalho em')).not.toBeInTheDocument();
  });

  it('shows no suggestions when every queue is empty', () => {
    renderEmpty({ triage: 0, awaitingReview: 0, impeded: 0, stationQueue: 0, utilityPending: 0 });
    expect(screen.getByRole('heading', { name: 'Tudo em dia' })).toBeInTheDocument();
    expect(screen.getByText('Nenhuma ocorrência nova.')).toBeInTheDocument();
    expect(screen.queryByText('Ainda tem trabalho em')).not.toBeInTheDocument();
  });
});
