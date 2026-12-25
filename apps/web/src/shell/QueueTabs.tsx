import type { PanelCounts } from '@alocidadao/shared';
import { Tabs } from '../ui/Tabs';
import { QUEUE_TABS } from './queue-tabs';
import { usePanel } from './use-panel';

interface QueueTabsProps {
  /**
   * Números que valem no lugar dos contadores do painel. Com uma secretaria escolhida, "Todas"
   * mostra o da fila dela: a soma de todas ao lado de 2 linhas parecia erro.
   */
  countsOverride?: Partial<PanelCounts>;
}

/** Abas de "Minha fila", com o número de cada uma (os mesmos contadores do painel). */
export function QueueTabs({ countsOverride }: QueueTabsProps = {}) {
  const { counts } = usePanel();
  return (
    <Tabs
      inline
      label="Filas"
      items={QUEUE_TABS.map((tab) => ({
        to: tab.to,
        label: tab.label,
        // O mesmo ícone do aviso do sino que leva a esta aba.
        icon: tab.icon,
        count: countsOverride?.[tab.counter] ?? counts?.[tab.counter],
        countLabel: (count: number) => `${count} ${count === 1 ? tab.unit[0] : tab.unit[1]}`,
      }))}
    />
  );
}
