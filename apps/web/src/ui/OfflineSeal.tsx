import type { WorkOrderOffline } from '@alocidadao/shared';
import { WifiOff } from 'lucide-react';
import { formatDateTime } from '../format/date';
import { Badge } from './Badge';
import styles from './OfflineSeal.module.css';

/**
 * "hora ajustada": a hora do celular foi desconsiderada (no futuro ou antes do evento anterior) e
 * vale a chegada. Abre a explicação ao toque; o selo e o registro de campo usam o mesmo.
 */
export function AdjustedTime() {
  return (
    <details className={styles.adjusted}>
      <summary>hora ajustada</summary>
      <span className={styles.adjustedText}>
        A hora do celular não servia (no futuro ou antes do registro anterior): vale a chegada.
      </span>
    </details>
  );
}

/**
 * Selo "Registrado sem internet" numa linha: o selo e a hora em que a ação chegou ao servidor (a
 * hora mostrada na tela é a do campo). Quando a hora do celular foi desconsiderada (no futuro ou
 * antes do evento anterior), um "hora ajustada" abre a explicação ao toque, em vez de uma frase
 * de duas linhas que empurrava o detalhe para baixo do rodapé no celular (#22).
 */
export function OfflineSeal({ offline }: { offline: WorkOrderOffline }) {
  return (
    <span className={styles.seal}>
      <Badge tone="muted" size="sm" icon={<WifiOff aria-hidden="true" />}>
        Registrado sem internet
      </Badge>
      <span className={styles.arrival}>chegou {formatDateTime(new Date(offline.receivedAt))}</span>
      {offline.fieldTimeAdjusted ? <AdjustedTime /> : null}
    </span>
  );
}
