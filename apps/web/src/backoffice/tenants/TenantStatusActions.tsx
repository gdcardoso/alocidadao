import type { TenantStatus } from '@alocidadao/shared';
import { CircleCheck, LogIn, Play, TriangleAlert } from 'lucide-react';
import { useState } from 'react';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import styles from './TenantDetailPage.module.css';
import { joinPt, missingForActivation, type ActivationReadiness } from './activation-readiness';
import { useTenantStatusChange } from './use-tenant-status';

export interface TenantStatusActionsProps {
  tenantId: string;
  displayName: string;
  status: TenantStatus;
  /** Só o admin da plataforma muda o status. */
  isAdmin: boolean;
  entering: boolean;
  onEnter: () => void;
  /** O que a prefeitura já tem para atender: ativar sem isso deixa relatos sem ninguém (J04). */
  readiness?: ActivationReadiness;
}

/**
 * Ações do cabeçalho da P3: entrar no painel e, para o admin, ativar e reativar. Suspender, raro
 * e destrutivo, fica na aba Contrato, longe de "Entrar no painel" (A278).
 */
export function TenantStatusActions({
  tenantId,
  displayName,
  status,
  isAdmin,
  entering,
  onEnter,
  readiness,
}: TenantStatusActionsProps) {
  const missing = missingForActivation(readiness);
  const [confirming, setConfirming] = useState(false);
  const change = useTenantStatusChange(tenantId, () => setConfirming(false));

  const suspended = status === 'suspended';
  return (
    <div className={styles.actions}>
      <div className={styles.actionButtons}>
        {isAdmin && status === 'suspended' ? (
          <Button
            size="md"
            icon={<Play size={16} aria-hidden />}
            disabled={change.isPending}
            onClick={() => change.mutate('reactivate')}
          >
            Reativar
          </Button>
        ) : null}
        {isAdmin && status === 'onboarding' ? (
          <Button
            size="md"
            icon={<CircleCheck size={16} aria-hidden />}
            onClick={() => setConfirming(true)}
          >
            Ativar prefeitura
          </Button>
        ) : null}
        <Button
          size="md"
          icon={<LogIn size={16} aria-hidden />}
          disabled={suspended || entering}
          aria-describedby={suspended ? 'enter-help' : undefined}
          onClick={onEnter}
        >
          Entrar no painel da prefeitura
        </Button>
      </div>
      {suspended ? (
        <p id="enter-help" className={styles.actionHelp}>
          Reative a prefeitura para entrar no painel.
        </p>
      ) : null}

      {confirming ? (
        <ConfirmDialog
          title={`Ativar ${displayName}?`}
          text="Ela passa a aparecer para os cidadãos do município, que poderão registrar relatos."
          confirmLabel={missing.length > 0 ? 'Ativar mesmo assim' : 'Ativar'}
          tone="primary"
          pending={change.isPending}
          onConfirm={() => change.mutate('activate')}
          onClose={() => setConfirming(false)}
        >
          {/* Avisa, não impede: a implantação pode ter motivo para abrir antes (J04). */}
          {missing.length > 0 ? (
            <p className={styles.readiness} role="note">
              <TriangleAlert size={16} aria-hidden="true" />
              <span>
                Ainda não há {joinPt(missing, 'nem')}. Os relatos vão chegar sem ninguém para
                atender.
              </span>
            </p>
          ) : null}
        </ConfirmDialog>
      ) : null}
    </div>
  );
}
