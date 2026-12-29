import type { TenantTabProps } from '../tenant-tabs';
import { NeighborhoodsSection } from './NeighborhoodsSection';
import styles from './ReadOnlyTab.module.css';

/**
 * Aba Parâmetros da P3: configurações da prefeitura que a equipe Alô Cidadão define e o painel só
 * mostra. Hoje, os bairros. O raio de duplicidade saiu daqui: é da atividade, igual em todas as
 * prefeituras, no catálogo de atividades.
 */
export function ParametersTab({ tenant, isAdmin }: TenantTabProps) {
  return (
    <div className={styles.column}>
      <NeighborhoodsSection tenant={tenant} isAdmin={isAdmin} />
    </div>
  );
}
