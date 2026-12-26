import type { TriageRow } from '@alocidadao/shared';
import { MousePointerClick } from 'lucide-react';
import { useState } from 'react';
import { SelectionMap } from '../map/SelectionMap';
import { Button } from '../ui/Button';
import styles from './TriagePage.module.css';

export interface TriageMapProps {
  rows: readonly TriageRow[];
  checked: ReadonlySet<string>;
  /** Relatos num lote ou roteiro esperando o Desfazer: não entram na seleção. */
  inFlight: ReadonlySet<string>;
  onToggle: (id: string) => void;
  /** Soma os relatos à seleção (área ou visíveis). */
  onAdd: (ids: string[]) => void;
}

/**
 * Triagem no mapa (#13): a mesma seleção da lista. Clicar num ponto marca ou desmarca; Shift +
 * arrastar marca uma área; "Selecionar os visíveis" marca o que está na tela (também por teclado).
 */
export function TriageMap({ rows, checked, inFlight, onToggle, onAdd }: TriageMapProps) {
  const [visible, setVisible] = useState<string[]>([]);
  const available = rows.filter((row) => !inFlight.has(row.occurrenceId));
  const ids = new Set(available.map((row) => row.occurrenceId));
  const visibleIds = visible.filter((id) => ids.has(id));
  const newVisible = visibleIds.filter((id) => !checked.has(id));

  return (
    <div className={styles.mapView}>
      <div className={styles.mapToolbar}>
        <p className={styles.mapHint}>
          <MousePointerClick size={16} aria-hidden="true" />
          Clique num ponto para marcar. Shift + arrastar marca uma área.
        </p>
        <Button
          variant="secondary"
          size="sm"
          disabled={newVisible.length === 0}
          onClick={() => onAdd(newVisible)}
        >
          {visibleIds.length === 0
            ? 'Selecionar os visíveis'
            : `Selecionar os visíveis (${visibleIds.length})`}
        </Button>
      </div>
      <SelectionMap
        className={styles.mapFrame}
        label="Mapa da Triagem"
        points={available.map((row) => ({
          id: row.occurrenceId,
          location: row.location,
          // A dica diz o que é o pino sem voltar à Lista (A253).
          hint: [
            row.categoryName,
            `${row.protocol} · ${row.requestCount === 1 ? '1 relato' : `${row.requestCount} relatos`}`,
            row.address ?? 'Sem endereço',
          ],
        }))}
        selectedIds={checked}
        onToggle={(id) => {
          if (ids.has(id)) onToggle(id);
        }}
        onSelectArea={(area) => onAdd(area.filter((id) => ids.has(id)))}
        onVisibleChange={setVisible}
      />
    </div>
  );
}
