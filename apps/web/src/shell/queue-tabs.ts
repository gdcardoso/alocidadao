import type { PanelCounts } from '@alocidadao/shared';
import {
  ClipboardCheck,
  Droplets,
  Inbox,
  Layers,
  OctagonAlert,
  type LucideIcon,
} from 'lucide-react';

export interface QueueTab {
  to: string;
  /** Rótulo da aba em "Minha fila". */
  label: string;
  /** Rótulo fora das abas (ex.: na fila vazia, "Ainda tem trabalho em"). */
  longLabel: string;
  icon: LucideIcon;
  counter: keyof PanelCounts;
  /** O que o número conta, para o leitor de tela: singular e plural. */
  unit: readonly [string, string];
  /**
   * Espera de terceiros (a concessionária): não é trabalho a fazer agora, então a fila vazia não
   * a sugere como "Ainda tem trabalho em".
   */
  waiting?: boolean;
}

const OCCURRENCES = ['ocorrência', 'ocorrências'] as const;
const ACTIVITIES = ['atividade', 'atividades'] as const;

/**
 * Abas de "Minha fila". Todas é a fila dos postos (pela etapa atual do workflow); as outras são
 * recortes pela categoria. As rotas antigas continuam valendo.
 */
export const QUEUE_TABS: QueueTab[] = [
  {
    to: '/fila',
    label: 'Todas',
    longLabel: 'Fila das suas secretarias',
    icon: Layers,
    counter: 'stationQueue',
    unit: OCCURRENCES,
  },
  {
    to: '/triagem',
    label: 'Triagem',
    longLabel: 'Triagem',
    icon: Inbox,
    counter: 'triage',
    unit: OCCURRENCES,
  },
  {
    to: '/revisao',
    label: 'Revisão',
    longLabel: 'Aguardando revisão',
    icon: ClipboardCheck,
    counter: 'awaitingReview',
    unit: ACTIVITIES,
  },
  {
    to: '/impedimentos',
    label: 'Impedimentos',
    longLabel: 'Impedimentos',
    icon: OctagonAlert,
    counter: 'impeded',
    unit: ACTIVITIES,
  },
  {
    to: '/concessionaria',
    label: 'Concessionária',
    longLabel: 'Pendentes da concessionária',
    icon: Droplets,
    counter: 'utilityPending',
    unit: OCCURRENCES,
    waiting: true,
  },
];

export const QUEUE_PATHS = QUEUE_TABS.map((tab) => tab.to);
