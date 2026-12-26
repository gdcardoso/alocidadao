import type { OccurrencePoint } from '@alocidadao/shared';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { MapLegend } from './MapLegend';
import { MapList } from './MapList';

const point = (over: Partial<OccurrencePoint>): OccurrencePoint => ({
  id: '11111111-1111-4111-8111-111111111111',
  location: { lat: -23.5, lng: -46.6 },
  categoryId: '22222222-2222-4222-8222-222222222222',
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  status: 'triage',
  requestCount: 1,
  hasRisk: false,
  address: 'Rua das Flores, 120',
  statusSince: '2026-10-20T12:00:00.000Z',
  deadlineStatus: 'none',
  dueAt: null,
  ...over,
});

describe('risco no mapa (#11)', () => {
  it('a lista do mapa diz "Risco" em texto na ocorrência com risco', async () => {
    render(
      <MapList
        items={[
          point({ hasRisk: true }),
          point({
            id: '33333333-3333-4333-8333-333333333333',
            categoryName: 'Iluminação',
            address: 'Av. Brasil, 10',
          }),
        ]}
        selectedId={null}
        onSelect={vi.fn()}
      />,
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Ver em lista (2)' }));
    const risky = screen.getByText('Buraco na via').closest('button') as HTMLElement;
    expect(within(risky).getByText('Risco')).toBeInTheDocument();
    const calm = screen.getByText('Iluminação').closest('button') as HTMLElement;
    expect(within(calm).queryByText('Risco')).toBeNull();
  });

  it('escolher uma ocorrência fecha a lista, para a gaveta ficar à vista', async () => {
    const onSelect = vi.fn();
    render(<MapList items={[point({})]} selectedId={null} onSelect={onSelect} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Ver em lista (1)' }));
    await user.click(screen.getByText('Buraco na via').closest('button') as HTMLElement);
    expect(onSelect).toHaveBeenCalledWith(point({}).id);
    expect(screen.queryByRole('region', { name: 'Ocorrências no mapa' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Ver em lista (1)' })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
  });

  it('a legenda explica a marca vermelha (o anel fica só para o grupo)', () => {
    render(<MapLegend />);
    expect(
      screen.getByText('Marca vermelha no canto: algum relato indicou risco'),
    ).toBeInTheDocument();
    expect(screen.getByText('Com anel e número: grupo de ocorrências')).toBeInTheDocument();
  });
});
