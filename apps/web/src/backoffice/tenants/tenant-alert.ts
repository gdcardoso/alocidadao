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
 * Todos os alertas, o mais grave primeiro (são no máximo três). A lista de prefeituras mostra
 * todos, um por linha: "· mais 1 alerta" não tinha como ser lido ali (A279).
 */
export function tenantAlerts(summary: AlertInput): TenantAlert[] {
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
  return alerts;
}
