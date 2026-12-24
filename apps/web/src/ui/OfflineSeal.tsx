import type { WorkOrderOffline } from '@alocidadao/shared';
import { WifiOff } from 'lucide-react';
import { formatDateTime } from '../format/date';
import { Badge } from './Badge';
import styles from './OfflineSeal.module.css';

/**
 * Quando a ação do agente chegou ao servidor e, se for o caso, que a hora do celular foi
 * desconsiderada (no futuro ou antes do evento anterior): vale a chegada (#22).
 */
function offlineArrivalText(offline: WorkOrderOffline): string {
  const arrived = `chegou ${formatDateTime(new Date(offline.receivedAt))}`;
  return offline.fieldTimeAdjusted
    ? `${arrived} · hora do celular desconsiderada, vale a chegada`
    : arrived;
}

/**
 * Selo "Registrado sem internet": a ação foi feita sem conexão e chegou depois. Em texto (o ícone
 * só acompanha), com a hora da chegada ao lado; a hora mostrada na tela é a do campo.
 */
export function OfflineSeal({ offline }: { offline: WorkOrderOffline }) {
  return (
    <span className={styles.seal}>
      <Badge tone="muted" icon={<WifiOff aria-hidden="true" />}>
        Registrado sem internet
      </Badge>
      <span className={styles.arrival}>{offlineArrivalText(offline)}</span>
    </span>
  );
}
