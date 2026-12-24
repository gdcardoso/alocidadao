import { REQUEST_STATUS_LABELS, type IconGroup, type RequestStatus } from '@alocidadao/shared';
import {
  Ban,
  CircleAlert,
  CircleCheck,
  CircleEllipsis,
  CirclePause,
  CircleX,
  Construction,
  Droplets,
  Footprints,
  HardHat,
  Inbox,
  Lightbulb,
  PawPrint,
  Signpost,
  Trash2,
  Trees,
  type LucideIcon,
} from 'lucide-react-native';
import type { ColorToken } from './palette';

/** Ícones do catálogo da demo, pelo nome Lucide gravado na categoria. */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  construction: Construction,
  lightbulb: Lightbulb,
  'trash-2': Trash2,
  trees: Trees,
  droplets: Droplets,
  footprints: Footprints,
  signpost: Signpost,
  'paw-print': PawPrint,
  'circle-ellipsis': CircleEllipsis,
};

/** Componente do ícone da categoria; nome desconhecido ou vazio vira "Outro". */
export function categoryIcon(name: string | null): LucideIcon {
  return (name && CATEGORY_ICONS[name]) || CircleEllipsis;
}

/** Papéis do tema (ver palette.ts): o componente resolve a cor do tema atual. */
export interface ColorPair {
  bg: ColorToken;
  fg: ColorToken;
}

const GROUP_COLORS: Record<IconGroup, ColorPair> = {
  infrastructure: { bg: 'primaryFill', fg: 'onPrimary' },
  environment: { bg: 'brandGreen', fg: 'onBrandGreen' },
  public_services: { bg: 'brandYellow', fg: 'onBrandYellow' },
};

/** Fundo e cor do ícone conforme o grupo da categoria. */
export function groupColors(group: IconGroup): ColorPair {
  return GROUP_COLORS[group];
}

export interface StatusBadgeStyle extends ColorPair {
  label: string;
  icon: LucideIcon;
}

const BADGES: Record<RequestStatus, Omit<StatusBadgeStyle, 'label'>> = {
  open: { icon: Inbox, bg: 'border', fg: 'textSecondary' },
  in_progress: { icon: HardHat, bg: 'primarySoft', fg: 'primary' },
  // Espera de terceiro: neutro, como aberta (âmbar é "depende do cidadão"), com pausa.
  pending_utility: { icon: CirclePause, bg: 'border', fg: 'textSecondary' },
  awaiting_confirmation: { icon: CircleAlert, bg: 'warningSoft', fg: 'warning' },
  completed: { icon: CircleCheck, bg: 'successSoft', fg: 'success' },
  // O Pencil não desenha cancelada: selo neutro, como aberta.
  cancelled: { icon: Ban, bg: 'border', fg: 'textSecondary' },
  rejected: { icon: CircleX, bg: 'dangerSoft', fg: 'danger' },
};

/** Selo de status da lista. Na lista, o pedido de confirmação fala com o cidadão. */
export function statusBadge(status: RequestStatus): StatusBadgeStyle {
  const label =
    status === 'awaiting_confirmation'
      ? 'Aguardando sua confirmação'
      : REQUEST_STATUS_LABELS[status];
  return { label, ...BADGES[status] };
}
