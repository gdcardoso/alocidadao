import type { OccurrenceStepEventRow } from '@alocidadao/shared';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { StepTimeline } from './StepTimeline';

const event = (extra: Partial<OccurrenceStepEventRow>): OccurrenceStepEventRow => ({
  id: crypto.randomUUID(),
  eventKind: 'enter',
  fromStepId: null,
  fromStepName: null,
  toStepId: crypto.randomUUID(),
  toStepName: 'Triagem',
  fromDepartmentName: null,
  toDepartmentName: 'Prefeitura',
  transitionKey: null,
  transitionLabel: null,
  trigger: null,
  actorName: 'Maria Souza',
  comment: null,
  visibleToCitizen: true,
  opening: 'citizen',
  route: null,
  photoUrls: [],
  createdAt: '2026-12-20T13:05:00.000Z',
  ...extra,
});

describe('StepTimeline', () => {
  it('o primeiro evento é a abertura pelo cidadão, com a etapa onde entrou', () => {
    render(
      <StepTimeline
        history={[
          event({}),
          event({
            eventKind: 'transition',
            fromStepName: 'Triagem',
            toStepName: 'Execução',
            transitionLabel: 'Encaminhar',
            toDepartmentName: 'Obras',
            createdAt: '2026-12-20T15:00:00.000Z',
          }),
        ]}
      />,
    );
    const items = within(screen.getByRole('list', { name: 'Histórico de etapas' })).getAllByRole(
      'listitem',
    );
    expect(items[0]).toHaveTextContent('Aberta pelo cidadão → Triagem');
    expect(items[0]).toHaveTextContent('Secretaria: Prefeitura · Maria Souza');
    expect(items[1]).toHaveTextContent('Encaminhar → Execução');
  });

  it('a ocorrência nascida de uma separação diz isso no primeiro evento', () => {
    render(<StepTimeline history={[event({ opening: 'split', actorName: 'Gestor' })]} />);
    expect(screen.getByRole('listitem')).toHaveTextContent(
      'Separada de outra ocorrência → Triagem',
    );
  });

  it('a entrada preenchida depois (sem autor) diz só "Aberta", sem a etapa', () => {
    render(
      <StepTimeline
        history={[event({ opening: 'backfill', actorName: null, toStepName: 'Concluída' })]}
      />,
    );
    const item = screen.getByRole('listitem');
    expect(item).toHaveTextContent(/^Aberta/);
    expect(item).not.toHaveTextContent('Concluída');
    expect(item).not.toHaveTextContent('cidadão');
  });

  it('as fotos da transição aparecem como links para a imagem (#11)', () => {
    render(
      <StepTimeline
        history={[
          event({
            eventKind: 'transition',
            opening: null,
            transitionLabel: 'Encaminhar para Obras',
            toStepName: 'Parecer',
            photoUrls: ['https://storage.test/a.jpg', 'https://storage.test/b.jpg'],
          }),
        ]}
      />,
    );
    const list = screen.getByRole('list', { name: 'Fotos da transição' });
    const links = within(list).getAllByRole('link');
    expect(links.map((link) => link.getAttribute('href'))).toEqual([
      'https://storage.test/a.jpg',
      'https://storage.test/b.jpg',
    ]);
    expect(within(list).getByAltText('Foto 1 da transição (abre em nova aba)')).toBeInTheDocument();
  });

  it('mostra a entrada no roteiro na atribuição e a saída como evento próprio (#13)', () => {
    const route = { id: crypto.randomUUID(), name: 'Setor Norte' };
    render(
      <StepTimeline
        history={[
          event({
            eventKind: 'transition',
            transitionKey: 'atribuir',
            transitionLabel: 'Atribuir a uma equipe',
            toStepName: 'Execução',
            opening: null,
            route: { ...route, position: 3 },
          }),
          event({
            eventKind: 'route_removed',
            toStepName: 'Execução',
            opening: null,
            comment: 'Tirada do roteiro Setor Norte',
            route: { ...route, position: null },
          }),
        ]}
      />,
    );
    const items = screen.getAllByRole('listitem');
    expect(
      within(items[0]!).getByText('Entrou no roteiro Setor Norte (parada 3)'),
    ).toBeInTheDocument();
    expect(within(items[1]!).getByText('Tirada do roteiro Setor Norte')).toBeInTheDocument();
    expect(within(items[1]!).queryByText(/Entrou no roteiro/)).not.toBeInTheDocument();
  });
});
