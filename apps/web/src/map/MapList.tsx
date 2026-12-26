import {
  deadlineTag,
  PANEL_OCCURRENCE_STATUS_LABELS,
  type OccurrencePoint,
} from '@alocidadao/shared';
import { List, X } from 'lucide-react';
import { useId, useState } from 'react';
import { useNow } from '../format/use-now';
import { CategorySquare } from '../ui/CategorySquare';
import { lateBand } from '../ui/late-band';
import { LateText } from '../ui/LateText';
import { CardMeta } from '../ui/CardMeta';
import { RiskBadge } from '../ui/RiskBadge';
import styles from './MapList.module.css';

export interface MapListProps {
  items: readonly OccurrencePoint[];
  selectedId: string | null;
  onSelect: (occurrenceId: string) => void;
}

function reportsLabel(count: number): string {
  return count === 1 ? '1 relato' : `${count} relatos`;
}

/**
 * As ocorrências do mapa em lista: o caminho de quem usa teclado ou leitor de tela (os pinos
 * ficam no canvas e não recebem foco) e um jeito rápido de varrer tudo. Mais atrasadas primeiro.
 */
export function MapList({ items, selectedId, onSelect }: MapListProps) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const now = useNow();
  const sorted = items.toSorted((a, b) => {
    const due = (item: OccurrencePoint) => (item.dueAt ? Date.parse(item.dueAt) : Infinity);
    return due(a) - due(b);
  });

  return (
    <>
      <button
        type="button"
        className={styles.toggle}
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
      >
        <List size={16} aria-hidden="true" />
        {open ? 'Fechar lista' : `Ver em lista (${items.length})`}
      </button>
      {open ? (
        <section id={panelId} className={styles.panel} aria-label="Ocorrências no mapa">
          <header className={styles.header}>
            <h2 className={styles.title}>
              {items.length === 1 ? '1 ocorrência' : `${items.length} ocorrências`}
            </h2>
            <button
              type="button"
              className={styles.close}
              aria-label="Fechar lista"
              onClick={() => setOpen(false)}
            >
              <X size={18} aria-hidden="true" />
            </button>
          </header>
          <ul className={styles.list}>
            {sorted.map((item) => (
              <li key={item.id}>
                <button
                  type="button"
                  className={styles.item}
                  aria-current={item.id === selectedId ? 'true' : undefined}
                  onClick={() => {
                    // A lista cobria o mapa e a gaveta: escolhida a ocorrência, ela sai da frente.
                    setOpen(false);
                    onSelect(item.id);
                  }}
                >
                  <CategorySquare
                    icon={item.icon ?? 'circle-ellipsis'}
                    iconGroup={item.iconGroup}
                    size={32}
                  />
                  <span className={styles.text}>
                    <span className={styles.titleLine}>
                      <strong>{item.categoryName}</strong>
                      {item.hasRisk ? <RiskBadge size="sm" /> : null}
                    </span>
                    <span className={styles.meta}>
                      <CardMeta
                        items={[
                          item.address,
                          PANEL_OCCURRENCE_STATUS_LABELS[item.status],
                          reportsLabel(item.requestCount),
                        ]}
                      />
                    </span>
                    {item.dueAt ? (
                      <span className={styles.due}>
                        <LateText band={lateBand(new Date(item.dueAt), now)}>
                          {deadlineTag(item.dueAt, now)}
                        </LateText>
                      </span>
                    ) : null}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
