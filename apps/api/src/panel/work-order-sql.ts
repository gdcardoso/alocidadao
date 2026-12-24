import { schema } from '@alocidadao/db';
import { IMPEDIMENT_REASONS, type ImpedimentReason } from '@alocidadao/shared';
import { sql, type SQL } from 'drizzle-orm';

const { workOrders } = schema;

/**
 * Desde quando a atividade (a tabela `work_orders`, sem apelido, na consulta) está no status
 * atual: a hora do evento mais recente dela com `to_status` igual ao status atual (a hora do
 * campo nas ações do agente, #22; senão a chegada).
 * Sem evento, `work_orders.updated_at`.
 */
export function workOrderStatusSinceSql(): SQL<Date> {
  return sql<Date>`coalesce(
    (
      -- Mesma regra de statusEventAtSql() (status-event-time.ts), com o apelido da subconsulta.
      select max(coalesce(se.occurred_at, se.created_at))
      from status_events se
      where se.tenant_id = work_orders.tenant_id
        and se.work_order_id = work_orders.id
        and se.to_status = work_orders.status::text
        -- Mudar só o prazo grava um evento com o mesmo status: não reinicia a espera.
        and se.from_status is distinct from se.to_status
    ),
    work_orders.updated_at
  )`.mapWith(workOrders.updatedAt);
}

/** O motivo vem de texto livre no banco: o que não for um motivo conhecido vira null. */
export const parseImpedimentReason = (value: string | null): ImpedimentReason | null =>
  IMPEDIMENT_REASONS.find((reason) => reason === value) ?? null;
