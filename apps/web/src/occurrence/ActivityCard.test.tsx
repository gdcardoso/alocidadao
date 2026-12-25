import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ActivityCard } from './ActivityCard';

const now = new Date('2026-12-15T12:00:00Z');
const base = {
  id: '11111111-1111-4111-8111-111111111111',
  teamId: '22222222-2222-4222-8222-222222222222',
  teamName: 'Equipe Asfalto',
  dueAt: '2026-12-20T02:59:59Z',
  statusSince: '2026-12-10T12:00:00Z',
  impedimentReason: null,
};

describe('ActivityCard', () => {
  it('rework: who asked, the reasons, the message and the instructions', () => {
    render(
      <ActivityCard
        now={now}
        workOrder={{
          ...base,
          status: 'rework_requested',
          managerInstructions: 'Isolar a faixa.',
          statusNote: {
            text: 'Faltou a foto de perto.',
            reasons: ['new_photos'],
            authorName: 'Carlos',
            at: '2026-12-13T12:00:00Z',
          },
        }}
      />,
    );
    expect(screen.getByText('Equipe Asfalto')).toBeInTheDocument();
    expect(screen.getByText('Ajuste pedido por Carlos, há 2 dias')).toBeInTheDocument();
    expect(screen.getByText('Tirar novas fotos')).toBeInTheDocument();
    expect(screen.getByText('Faltou a foto de perto.')).toBeInTheDocument();
    expect(screen.getByText('Isolar a faixa.')).toBeInTheDocument();
    // Só a data: a etiqueta de atraso, com dono, fica no cabeçalho da gaveta.
    expect(screen.getByText('Prazo combinado')).toBeInTheDocument();
    expect(screen.queryByText(/^Vence/)).not.toBeInTheDocument();
  });

  it('assigned without instructions or deadline: no empty blocks', () => {
    render(
      <ActivityCard
        now={now}
        workOrder={{
          ...base,
          dueAt: null,
          status: 'assigned',
          managerInstructions: null,
          statusNote: null,
        }}
      />,
    );
    expect(screen.getByText('Sem prazo')).toBeInTheDocument();
    expect(screen.queryByText('Instruções para o agente')).not.toBeInTheDocument();
  });

  it('impeded: the date is the one the team had', () => {
    render(
      <ActivityCard
        now={now}
        workOrder={{
          ...base,
          status: 'impeded',
          impedimentReason: 'missing_material',
          managerInstructions: null,
          statusNote: {
            text: 'Precisa de uma carga inteira.',
            reasons: [],
            authorName: 'Ana',
            at: '2026-12-13T12:00:00Z',
          },
        }}
      />,
    );
    expect(screen.getByText('Prazo combinado com a equipe era')).toBeInTheDocument();
    // O motivo vem junto da nota do agente.
    expect(
      screen.getByText('Impedimento: Falta material ou equipamento · Ana, há 2 dias'),
    ).toBeInTheDocument();
  });

  it('ação registrada sem internet: selo em texto com a hora da chegada', () => {
    render(
      <ActivityCard
        now={now}
        workOrder={{
          ...base,
          status: 'awaiting_review',
          managerInstructions: null,
          statusNote: null,
          offline: { receivedAt: '2026-12-14T21:05:00Z', fieldTimeAdjusted: false },
        }}
      />,
    );
    expect(screen.getByText('Registrado sem internet')).toBeInTheDocument();
    expect(screen.getByText('chegou 14 dez, 18:05')).toBeInTheDocument();
  });

  it('hora do celular desconsiderada: "hora ajustada" explica que vale a chegada', () => {
    render(
      <ActivityCard
        now={now}
        workOrder={{
          ...base,
          status: 'impeded',
          managerInstructions: null,
          statusNote: null,
          offline: { receivedAt: '2026-12-14T21:05:00Z', fieldTimeAdjusted: true },
        }}
      />,
    );
    expect(screen.getByText('chegou 14 dez, 18:05')).toBeInTheDocument();
    expect(screen.getByText('hora ajustada')).toBeInTheDocument();
    expect(screen.getByText(/A hora do celular não servia/)).toBeInTheDocument();
  });

  it('ação com internet: sem selo', () => {
    render(
      <ActivityCard
        now={now}
        workOrder={{
          ...base,
          status: 'in_execution',
          managerInstructions: null,
          statusNote: null,
          offline: null,
        }}
      />,
    );
    expect(screen.queryByText('Registrado sem internet')).not.toBeInTheDocument();
  });
});
