import { NEARBY_RADII, type NearbyRadius } from '@alocidadao/shared';
import { useMutation } from '@tanstack/react-query';
import { Radar } from 'lucide-react';
import { useId, useState } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import fields from '../ui/Field.module.css';
import { errorCode } from './use-occurrence-actions';
import styles from './NearbySelect.module.css';

const RADIUS_LABELS: Record<NearbyRadius, string> = {
  200: '200 m',
  500: '500 m',
  1000: '1 km',
};

/**
 * "Selecionar próximos" (#13): relatos da Triagem da mesma categoria e secretaria no raio,
 * somados à seleção da lista junto com o próprio relato.
 */
export function NearbySelect({
  occurrenceId,
  onSelect,
}: {
  occurrenceId: string;
  /** Devolve quantas entraram de fato: este anúncio é o único (a página não repete). */
  onSelect: (occurrenceIds: string[]) => number;
}) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const radiusId = useId();
  const [radius, setRadius] = useState<NearbyRadius>(500);
  const [status, setStatus] = useState('');
  const search = useMutation({
    mutationFn: () =>
      session.withAuth(() => api.panelTriageNearby(tenantId, { occurrenceId, radius })),
    onSuccess: ({ items }) => {
      const added = onSelect(items.map((item) => item.occurrenceId));
      const others = items.length - 1;
      const entered =
        added === 0
          ? 'Nenhuma nova entrou na seleção.'
          : added === 1
            ? '1 entrou na seleção.'
            : `${added} entraram na seleção.`;
      setStatus(
        others <= 0
          ? `Nenhuma outra ocorrência da mesma categoria em ${RADIUS_LABELS[radius]}. ${entered}`
          : `${others === 1 ? '1 ocorrência próxima encontrada' : `${others} ocorrências próximas encontradas`}. ${entered}`,
      );
    },
    onError: (error) =>
      setStatus(
        errorCode(error) === 'occurrence_unavailable'
          ? 'Esta ocorrência já saiu da Triagem.'
          : 'Não deu para buscar os próximos. Tente de novo.',
      ),
  });

  return (
    <div className={styles.nearby} role="group" aria-label="Selecionar próximos">
      <label className={styles.field} htmlFor={radiusId}>
        Ocorrências da mesma categoria a até
        <select
          id={radiusId}
          className={fields.select}
          value={radius}
          onChange={(event) => setRadius(Number(event.target.value) as NearbyRadius)}
        >
          {NEARBY_RADII.map((value) => (
            <option key={value} value={value}>
              {RADIUS_LABELS[value]}
            </option>
          ))}
        </select>
      </label>
      <Button
        variant="secondary"
        size="sm"
        icon={<Radar size={16} aria-hidden="true" />}
        disabled={search.isPending}
        onClick={() => search.mutate()}
      >
        Selecionar próximos
      </Button>
      <p className={styles.status} aria-live="polite">
        {status}
      </p>
    </div>
  );
}
