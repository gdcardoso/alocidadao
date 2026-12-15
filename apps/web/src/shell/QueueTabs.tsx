import { Tabs } from '../ui/Tabs';
import { QUEUE_TABS } from './queue-tabs';
import { usePanel } from './use-panel';

/** Abas de "Minha fila", com o número de cada uma (os mesmos contadores do painel). */
export function QueueTabs() {
  const { counts } = usePanel();
  return (
    <Tabs
      inline
      label="Filas"
      items={QUEUE_TABS.map((tab) => ({
        to: tab.to,
        label: tab.label,
        count: counts?.[tab.counter],
      }))}
    />
  );
}
