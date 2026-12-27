import type { TenantSummary } from '@alocidadao/shared';
import { lateSummary } from '../../ui/late-band';

export interface TenantAlert {
  tone: 'warning' | 'info';
  text: string;
}

type AlertInput = Pick<
  TenantSummary,
  'lateCount' | 'oldestDueAt' | 'staleImpedimentCount' | 'activeCategoryCount'
>;

/**
 * Todos os alertas, o mais grave primeiro (são no máximo três). A lista de prefeituras mostra
 * todos, um por linha: "· mais 1 alerta" não tinha como ser lido ali (A279). O atraso é o do
 * prazo atual da etapa, com o mesmo texto das filas do painel ("15 atrasadas, a mais atrasada há
 * 52 dias"): antes eram limites fixos que a prefeitura nunca via (A322).
 */
export function tenantAlerts(summary: AlertInput, now: Date): TenantAlert[] {
  const alerts: TenantAlert[] = [];
  if (summary.lateCount > 0) {
    alerts.push({
      tone: 'warning',
      text: lateSummary(summary.lateCount, summary.oldestDueAt, now),
    });
  }
  if (summary.staleImpedimentCount > 0) {
    const n = summary.staleImpedimentCount;
    alerts.push({
      tone: 'warning',
      text: `${n} ${n === 1 ? 'impedida' : 'impedidas'} há mais de 1 dia`,
    });
  }
  if (summary.activeCategoryCount === 0) {
    alerts.push({ tone: 'info', text: 'Sem categorias configuradas' });
  }
  return alerts;
}
