import type { Zone } from '@alocidadao/shared';
import { ZONE_LABELS } from '../citizen/zones';
import { ChoiceBar } from './ChoiceBar';

export interface ZoneTabsProps {
  tabs: readonly Zone[];
  value: Zone;
  onChange: (zone: Zone) => void;
}

/** Abas Zona Urbana / Zona Rural sobre a grade de tipos (RF-29), no padrão de cada sistema. */
export function ZoneTabs({ tabs, value, onChange }: ZoneTabsProps) {
  return (
    <ChoiceBar
      kind="segmented"
      choices={tabs.map((zone) => ({ key: zone, label: ZONE_LABELS[zone] }))}
      value={value}
      onChange={onChange}
      accessibilityLabel="Zona"
    />
  );
}
