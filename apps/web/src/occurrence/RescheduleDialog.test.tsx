import type { OccurrenceDetail } from '@alocidadao/shared';
import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { addDays, todayInSaoPaulo } from '../format/due-date';
import { formatTyped } from '../ui/date-picker';
import { RescheduleDialog } from './RescheduleDialog';

const occurrence = { category: { name: 'Buraco na via' } } as OccurrenceDetail;
const DAY = 24 * 60 * 60 * 1000;

function renderDialog(routeDueAt: string) {
  render(
    <RescheduleDialog
      occurrence={occurrence}
      workOrder={{
        status: 'assigned',
        teamName: 'Equipe Obras – Centro',
        dueAt: new Date(Date.now() - 10 * DAY).toISOString(),
        route: { name: 'Setor Sul', dueAt: routeDueAt, stopNumber: 2 },
      }}
      stepDays={7}
      pending={false}
      onCancel={() => {}}
      onConfirm={() => {}}
    />,
  );
  return screen.getByLabelText('Novo prazo combinado');
}

describe('Mudar prazo de parada de roteiro', () => {
  it('a sugestão não passa do fim do roteiro em dia', () => {
    const routeDue = new Date(Date.now() + 3 * DAY);
    const field = renderDialog(routeDue.toISOString());
    expect(field).toHaveValue(formatTyped(todayInSaoPaulo(routeDue)));
    expect(
      screen.getByText('Sugerido pelo fim do roteiro: a parada não passa do prazo dele.'),
    ).toBeInTheDocument();
  });

  it('com o roteiro vencido vale o prazo da etapa, e a frase diz que venceu', () => {
    const field = renderDialog(new Date(Date.now() - 2 * DAY).toISOString());
    expect(field).toHaveValue(formatTyped(addDays(todayInSaoPaulo(new Date()), 7)));
    expect(screen.getByText(/o roteiro venceu em/)).toBeInTheDocument();
  });
});
