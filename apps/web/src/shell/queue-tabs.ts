import type { PanelCounts } from '@alocidadao/shared';
import { ClipboardCheck, Inbox, Layers, OctagonAlert, type LucideIcon } from 'lucide-react';

export interface QueueTab {
  to: string;
  /** Rótulo da aba em "Minha fila". */
  label: string;
  /** Rótulo fora das abas (ex.: na fila vazia, "Ainda tem trabalho em"). */
  longLabel: string;
  icon: LucideIcon;
  counter: keyof PanelCounts;
}

/**
 * Abas de "Minha fila". Todas é a fila dos postos (pela etapa atual do workflow); as outras são
 * recortes pela categoria. As rotas antigas continuam valendo.
 */
export const QUEUE_TABS: QueueTab[] = [
  {
    to: '/fila',
    label: 'Todas',
    longLabel: 'Fila dos seus postos',
    icon: Layers,
    counter: 'stationQueue',
  },
  { to: '/triagem', label: 'Triagem', longLabel: 'Triagem', icon: Inbox, counter: 'triage' },
  {
    to: '/revisao',
    label: 'Aguardando revisão',
    longLabel: 'Aguardando revisão',
    icon: ClipboardCheck,
    counter: 'awaitingReview',
  },
  {
    to: '/impedimentos',
    label: 'Impedimentos',
    longLabel: 'Impedimentos',
    icon: OctagonAlert,
    counter: 'impeded',
  },
];

export const QUEUE_PATHS = QUEUE_TABS.map((tab) => tab.to);
