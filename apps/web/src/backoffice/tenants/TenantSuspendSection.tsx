import { Pause } from 'lucide-react';
import { useId, useState } from 'react';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import cardStyles from './NewTenantPage.module.css';
import { useTenantStatusChange } from './use-tenant-status';

export interface TenantSuspendSectionProps {
  tenantId: string;
  displayName: string;
}

/**
 * Suspender a prefeitura, no fim da aba Contrato: no cabeçalho, o botão vermelho ficava colado
 * em "Entrar no painel", onde a mão vai sempre (A278).
 */
export function TenantSuspendSection({ tenantId, displayName }: TenantSuspendSectionProps) {
  const ids = useId();
  const [confirming, setConfirming] = useState(false);
  const change = useTenantStatusChange(tenantId, () => setConfirming(false));
  return (
    <section className={cardStyles.card} aria-labelledby={`${ids}-suspend`}>
      <h2 id={`${ids}-suspend`} className={cardStyles.cardTitle}>
        Suspender a prefeitura
      </h2>
      <p className={cardStyles.help}>
        Os cidadãos deixam de registrar relatos no município, e gestores e agentes perdem o acesso.
        Dá para reativar depois.
      </p>
      <div>
        <Button
          variant="danger-text"
          size="md"
          icon={<Pause size={16} aria-hidden />}
          onClick={() => setConfirming(true)}
        >
          Suspender
        </Button>
      </div>
      {confirming ? (
        <ConfirmDialog
          title={`Suspender ${displayName}?`}
          text="Os cidadãos deixam de conseguir registrar relatos no município, e gestores e agentes perdem o acesso. Os relatos abertos ficam como estão."
          confirmLabel="Suspender"
          tone="danger"
          pending={change.isPending}
          onConfirm={() => change.mutate('suspend')}
          onClose={() => setConfirming(false)}
        />
      ) : null}
    </section>
  );
}
