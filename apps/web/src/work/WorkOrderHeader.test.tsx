import type { WorkOrderHeader as Header } from '@alocidadao/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { WorkOrderHeader } from './WorkOrderHeader';

const header: Header = {
  workOrderId: '11111111-1111-4111-8111-111111111111',
  occurrenceId: '22222222-2222-4222-8222-222222222222',
  status: 'awaiting_review',
  categoryName: 'Buraco',
  icon: null,
  iconGroup: 'infrastructure',
  categoryId: '33333333-3333-4333-8333-333333333333',
  departmentName: 'Obras',
  defaultDeadlineDays: 5,
  address: 'Rua A, 1',
  teamId: '44444444-4444-4444-8444-444444444444',
  teamName: 'Equipe Asfalto',
  agentName: 'Ana',
  // Feito no campo às 9h; chegou às 18h.
  eventAt: '2026-12-14T12:00:00Z',
  distanceM: 5,
  activeRequestCount: 1,
  managerInstructions: null,
  offline: { receivedAt: '2026-12-14T21:00:00Z', fieldTimeAdjusted: false },
};

describe('WorkOrderHeader', () => {
  it('mostra a hora do campo e o selo com a chegada', () => {
    render(<WorkOrderHeader header={header} dateLabel="Concluído em" lastItem="1 cidadão" />);
    expect(screen.getByText('Concluído em 14 dez, 09:00')).toBeInTheDocument();
    expect(screen.getByText('Registrado sem internet')).toBeInTheDocument();
    expect(screen.getByText('chegou 14 dez, 18:00')).toBeInTheDocument();
  });

  it('sem selo quando a ação chegou na hora', () => {
    render(
      <WorkOrderHeader
        header={{ ...header, offline: null }}
        dateLabel="Concluído em"
        lastItem="1 cidadão"
      />,
    );
    expect(screen.queryByText('Registrado sem internet')).not.toBeInTheDocument();
  });
});
