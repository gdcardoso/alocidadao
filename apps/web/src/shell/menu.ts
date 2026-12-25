import type { PanelContext, PanelCounts } from '@alocidadao/shared';
import {
  Building2,
  HardHat,
  Layers,
  List,
  Map as MapIcon,
  Route,
  Tags,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { QUEUE_PATHS } from './queue-tabs';

type CounterKey = keyof PanelCounts;

interface MenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Só o admin da prefeitura vê o item. */
  adminOnly?: boolean;
  counter?: { key: CounterKey; tone: 'primary' | 'warning' | 'danger' };
  /** Outras rotas em que o item fica ativo (as abas de "Minha fila"). */
  alsoActive?: string[];
  /** Rótulo curto da barra inferior do celular; sem ele, o item vai para "Mais". */
  shortLabel?: string;
}

interface MenuGroup {
  heading?: string;
  items: MenuItem[];
}

/**
 * Itens do menu. As quatro filas (Todas, Triagem, Revisão e Impedimentos) ficam em "Minha fila",
 * com um selo só; elas viram abas dentro dela (shell/queue-tabs.ts).
 */
export const MENU_GROUPS: MenuGroup[] = [
  {
    items: [
      { to: '/mapa', label: 'Mapa', icon: MapIcon, shortLabel: 'Mapa' },
      {
        to: '/fila',
        label: 'Minha fila',
        shortLabel: 'Fila',
        icon: Layers,
        counter: { key: 'stationQueue', tone: 'primary' },
        alsoActive: QUEUE_PATHS,
      },
    ],
  },
  {
    heading: 'Acompanhar',
    items: [
      {
        to: '/em-atendimento',
        label: 'Em atendimento',
        icon: HardHat,
        shortLabel: 'Atendimento',
      },
      { to: '/solicitacoes', label: 'Todos os relatos', icon: List, shortLabel: 'Relatos' },
      // Roteiros (#13): o NavLink marca por prefixo (encerrados e detalhe também).
      { to: '/roteiros', label: 'Roteiros', icon: Route },
    ],
  },
  {
    heading: 'Configurar',
    items: [
      { to: '/equipes', label: 'Equipes e agentes', icon: Users },
      { to: '/categorias', label: 'Categorias', icon: Tags, adminOnly: true },
      { to: '/dados', label: 'Dados da prefeitura', icon: Building2 },
    ],
  },
];

/** Iniciais das duas primeiras palavras do nome. */
export function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word.charAt(0).toUpperCase())
    .join('');
}

/** `Admin da prefeitura`, `Gestor · Obras, Limpeza` ou só `Gestor`. */
export function roleLabel(context: PanelContext): string {
  if (context.role === 'tenant_admin') return 'Admin da prefeitura';
  if (context.departments.length === 0) return 'Gestor';
  return `Gestor · ${context.departments.map((department) => department.name).join(', ')}`;
}
