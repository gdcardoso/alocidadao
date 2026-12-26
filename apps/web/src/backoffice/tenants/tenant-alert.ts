import type { TenantSummary } from '@alocidadao/shared';

export interface TenantAlert {
  tone: 'warning' | 'info';
  text: string;
}

type AlertInput = Pick<
  TenantSummary,
  'lateReviewCount' | 'staleImpedimentCount' | 'activeCategoryCount'
>;

/**
 * O alerta mais grave (revisão parada, impedimento parado, sem categorias) e, quando há outros,
 * quantos: "5 aguardando revisão há mais de 1 dia · mais 1 alerta". Antes os outros sumiam.
 */
export function tenantAlert(summary: AlertInput): TenantAlert | null {
  const alerts: TenantAlert[] = [];
  if (summary.lateReviewCount > 0) {
    alerts.push({
      tone: 'warning',
      text: `${summary.lateReviewCount} aguardando revisão há mais de 1 dia`,
    });
  }
  if (summary.staleImpedimentCount > 0) {
    const n = summary.staleImpedimentCount;
    alerts.push({
      tone: 'warning',
      text: `${n} ${n === 1 ? 'impedimento parado' : 'impedimentos parados'}`,
    });
  }
  if (summary.activeCategoryCount === 0) {
    alerts.push({ tone: 'info', text: 'Sem categorias configuradas' });
  }
  const [first, ...rest] = alerts;
  if (!first) return null;
  if (rest.length === 0) return first;
  return {
    tone: first.tone,
    text: `${first.text} · mais ${rest.length} ${rest.length === 1 ? 'alerta' : 'alertas'}`,
  };
}
