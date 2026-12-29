import { REQUEST_STATUS_LABELS, type IconGroup, type RequestStatus } from '@alocidadao/shared';
import {
  Axe,
  Ban,
  BrickWall,
  Bridge,
  Bug,
  Building2,
  Bus,
  Car,
  CarFront,
  CircleAlert,
  CircleCheck,
  CircleEllipsis,
  CircleHelp,
  CirclePause,
  CircleX,
  CloudRainWind,
  Construction,
  Cylinder,
  Dog,
  Droplet,
  Droplets,
  Fence,
  FileSearch,
  FileText,
  Flame,
  Flower2,
  Footprints,
  Fuel,
  Gavel,
  GripHorizontal,
  Hammer,
  HandCoins,
  HandHeart,
  HardHat,
  Hospital,
  House,
  Inbox,
  Info,
  Lamp,
  Landmark,
  Leaf,
  Lightbulb,
  Mailbox,
  Megaphone,
  MessageSquareHeart,
  Milk,
  Mountain,
  Package,
  Paintbrush,
  PawPrint,
  Pickaxe,
  Pill,
  Rat,
  Receipt,
  Recycle,
  Route,
  Scale,
  School,
  Scissors,
  Shield,
  ShieldCheck,
  ShoppingCart,
  Shovel,
  Shrub,
  Signpost,
  Siren,
  SprayCan,
  Stethoscope,
  Store,
  Sun,
  Syringe,
  Tractor,
  TrafficCone,
  Trash2,
  TreePine,
  Trees,
  TriangleAlert,
  Truck,
  Users,
  Volume2,
  Wallet,
  Waves,
  Wheat,
  ZapOff,
  type LucideIcon,
} from 'lucide-react-native';
import type { ColorToken } from './palette';

/** Ícones da lista fixa do catálogo (`ACTIVITY_ICON_OPTIONS`), pelo nome Lucide gravado. */
const CATEGORY_ICONS: Record<string, LucideIcon> = {
  construction: Construction,
  lightbulb: Lightbulb,
  lamp: Lamp,
  'cloud-rain-wind': CloudRainWind,
  waves: Waves,
  droplet: Droplet,
  droplets: Droplets,
  'trash-2': Trash2,
  recycle: Recycle,
  truck: Truck,
  trees: Trees,
  'tree-pine': TreePine,
  shrub: Shrub,
  leaf: Leaf,
  'flower-2': Flower2,
  scissors: Scissors,
  axe: Axe,
  shovel: Shovel,
  pickaxe: Pickaxe,
  hammer: Hammer,
  'hard-hat': HardHat,
  'brick-wall': BrickWall,
  fence: Fence,
  'grip-horizontal': GripHorizontal,
  cylinder: Cylinder,
  bridge: Bridge,
  mountain: Mountain,
  tractor: Tractor,
  wheat: Wheat,
  milk: Milk,
  'paw-print': PawPrint,
  dog: Dog,
  rat: Rat,
  bug: Bug,
  flame: Flame,
  sun: Sun,
  'spray-can': SprayCan,
  paintbrush: Paintbrush,
  megaphone: Megaphone,
  'volume-2': Volume2,
  signpost: Signpost,
  'traffic-cone': TrafficCone,
  route: Route,
  footprints: Footprints,
  'car-front': CarFront,
  car: Car,
  bus: Bus,
  fuel: Fuel,
  'zap-off': ZapOff,
  stethoscope: Stethoscope,
  hospital: Hospital,
  pill: Pill,
  syringe: Syringe,
  shield: Shield,
  'shield-check': ShieldCheck,
  siren: Siren,
  'triangle-alert': TriangleAlert,
  'hand-heart': HandHeart,
  users: Users,
  house: House,
  store: Store,
  'shopping-cart': ShoppingCart,
  school: School,
  'building-2': Building2,
  landmark: Landmark,
  'file-search': FileSearch,
  'file-text': FileText,
  receipt: Receipt,
  wallet: Wallet,
  'hand-coins': HandCoins,
  scale: Scale,
  gavel: Gavel,
  mailbox: Mailbox,
  'message-square-heart': MessageSquareHeart,
  package: Package,
  info: Info,
  'circle-help': CircleHelp,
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
