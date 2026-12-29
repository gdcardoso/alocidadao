import { REQUEST_STATUSES } from '@alocidadao/shared';
import { describe, expect, it, vi } from 'vitest';

// O lucide-react-native puxa o react-native, que não roda no Node: cada ícone vira o próprio nome.
vi.mock('lucide-react-native', () => {
  const names = [
    'Axe',
    'Ban',
    'BrickWall',
    'Bridge',
    'Bug',
    'Building2',
    'Bus',
    'Car',
    'CarFront',
    'CircleAlert',
    'CircleCheck',
    'CircleEllipsis',
    'CircleHelp',
    'CirclePause',
    'CircleX',
    'CloudRainWind',
    'Construction',
    'Cylinder',
    'Dog',
    'Droplet',
    'Droplets',
    'Fence',
    'FileSearch',
    'FileText',
    'Flame',
    'Flower2',
    'Footprints',
    'Fuel',
    'Gavel',
    'GripHorizontal',
    'Hammer',
    'HandCoins',
    'HandHeart',
    'HardHat',
    'Hospital',
    'House',
    'Inbox',
    'Info',
    'Lamp',
    'Landmark',
    'Leaf',
    'Lightbulb',
    'Mailbox',
    'Megaphone',
    'MessageSquareHeart',
    'Milk',
    'Mountain',
    'Package',
    'Paintbrush',
    'PawPrint',
    'Pickaxe',
    'Pill',
    'Rat',
    'Receipt',
    'Recycle',
    'Route',
    'Scale',
    'School',
    'Scissors',
    'Shield',
    'ShieldCheck',
    'ShoppingCart',
    'Shovel',
    'Shrub',
    'Signpost',
    'Siren',
    'SprayCan',
    'Stethoscope',
    'Store',
    'Sun',
    'Syringe',
    'Tractor',
    'TrafficCone',
    'Trash2',
    'TreePine',
    'Trees',
    'TriangleAlert',
    'Truck',
    'Users',
    'Volume2',
    'Wallet',
    'Waves',
    'Wheat',
    'ZapOff',
  ];
  return Object.fromEntries(names.map((name) => [name, name]));
});

const { categoryIcon, groupColors, statusBadge } = await import('./category');
const { ACTIVITY_ICON_OPTIONS } = await import('@alocidadao/shared');
const { palettes } = await import('./palette');

describe('category', () => {
  it('maps the demo catalog icons', () => {
    expect(categoryIcon('construction')).toBe('Construction');
    expect(categoryIcon('trash-2')).toBe('Trash2');
    expect(categoryIcon('paw-print')).toBe('PawPrint');
    expect(categoryIcon('circle-ellipsis')).toBe('CircleEllipsis');
  });

  it('todo ícone da lista fixa do catálogo tem desenho próprio', () => {
    for (const option of ACTIVITY_ICON_OPTIONS) {
      const expected = option.key
        .split('-')
        .map((word) => word[0]!.toUpperCase() + word.slice(1))
        .join('');
      expect(categoryIcon(option.key), option.key).toBe(expected);
    }
  });

  it('unknown icon falls back to CircleEllipsis', () => {
    expect(categoryIcon('rocket')).toBe('CircleEllipsis');
    expect(categoryIcon(null)).toBe('CircleEllipsis');
  });

  it('group colors follow the Pencil', () => {
    expect(groupColors('infrastructure')).toEqual({ bg: 'primaryFill', fg: 'onPrimary' });
    expect(groupColors('environment')).toEqual({ bg: 'brandGreen', fg: 'onBrandGreen' });
    expect(groupColors('public_services')).toEqual({
      bg: 'brandYellow',
      fg: 'onBrandYellow',
    });
  });

  it('statusBadge for every RequestStatus', () => {
    for (const status of REQUEST_STATUSES) {
      const badge = statusBadge(status);
      expect(badge.label.length).toBeGreaterThan(0);
      expect(badge.icon).toBeTruthy();
      // Papéis do tema: existem nas duas paletas.
      expect(palettes.light[badge.bg]).toMatch(/^#/);
      expect(palettes.dark[badge.fg]).toMatch(/^#/);
    }
    expect(statusBadge('open')).toEqual({
      label: 'Aberta',
      icon: 'Inbox',
      bg: 'border',
      fg: 'textSecondary',
    });
    expect(statusBadge('in_progress')).toEqual({
      label: 'Em atendimento',
      icon: 'HardHat',
      bg: 'primarySoft',
      fg: 'primary',
    });
    expect(statusBadge('pending_utility')).toEqual({
      label: 'Pendente (concessionária)',
      icon: 'CirclePause',
      bg: 'border',
      fg: 'textSecondary',
    });
    expect(statusBadge('awaiting_confirmation')).toEqual({
      label: 'Aguardando sua confirmação',
      icon: 'CircleAlert',
      bg: 'warningSoft',
      fg: 'warning',
    });
    expect(statusBadge('completed')).toEqual({
      label: 'Concluída',
      icon: 'CircleCheck',
      bg: 'successSoft',
      fg: 'success',
    });
    expect(statusBadge('rejected')).toEqual({
      label: 'Recusada',
      icon: 'CircleX',
      bg: 'dangerSoft',
      fg: 'danger',
    });
    expect(statusBadge('cancelled').label).toBe('Cancelada');
  });
});
