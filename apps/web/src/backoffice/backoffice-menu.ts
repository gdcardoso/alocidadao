import {
  Building2,
  Globe,
  Shapes,
  Landmark,
  LayoutTemplate,
  MapPinned,
  ScrollText,
  ShieldUser,
  type LucideIcon,
} from 'lucide-react';

export interface BackofficeMenuItem {
  to: string;
  label: string;
  icon: LucideIcon;
  /** Só o Admin vê o item (o Suporte não entra na P6 nem na P7). */
  adminOnly?: boolean;
  /** Rótulo da barra inferior do celular; sem ele, o item fica em "Mais". */
  shortLabel?: string;
}

/** Itens do menu escuro do backoffice (componente `mQMT4` do Pencil). */
export const BACKOFFICE_MENU: BackofficeMenuItem[] = [
  {
    to: '/backoffice/prefeituras',
    label: 'Prefeituras',
    icon: Building2,
    shortLabel: 'Prefeituras',
  },
  {
    to: '/backoffice/secretarias',
    label: 'Secretarias',
    icon: Landmark,
    shortLabel: 'Secretarias',
  },
  // Sem `shortLabel`: no celular o catálogo de atividades fica em "Mais" (edição longa, de mesa).
  { to: '/backoffice/atividades', label: 'Atividades', icon: Shapes },
  {
    to: '/backoffice/templates',
    label: 'Templates',
    icon: LayoutTemplate,
    shortLabel: 'Templates',
  },
  {
    to: '/backoffice/interesse',
    label: 'Interesse por cidade',
    icon: MapPinned,
    shortLabel: 'Interesse',
  },
  { to: '/backoffice/equipe', label: 'Equipe Alô Cidadão', icon: ShieldUser, adminOnly: true },
  { to: '/backoffice/site', label: 'Site', icon: Globe, adminOnly: true },
  { to: '/backoffice/auditoria', label: 'Auditoria', icon: ScrollText, adminOnly: true },
];
