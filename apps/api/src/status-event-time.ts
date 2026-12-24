import { schema } from '@alocidadao/db';
import type { WorkOrderOffline } from '@alocidadao/shared';
import { sql, type SQL } from 'drizzle-orm';

const { statusEvents } = schema;

/**
 * Quando o evento aconteceu (#22): a hora do campo das ações do agente (`occurred_at`) ou, nos
 * demais eventos, a chegada ao servidor (`created_at`). Use para mostrar e ordenar eventos.
 */
export function statusEventAtSql(): SQL<Date> {
  return sql<Date>`coalesce(${statusEvents.occurredAt}, ${statusEvents.createdAt})`.mapWith(
    statusEvents.createdAt,
  );
}

/**
 * O evento mudou o status. Mudar só o prazo grava um evento com o mesmo status, que não conta
 * como "evento anterior" da hora do campo nem como o evento que levou ao status atual.
 */
export function statusChangedSql(): SQL<boolean> {
  return sql<boolean>`${statusEvents.fromStatus} is distinct from ${statusEvents.toStatus}`;
}

/**
 * Selo "Registrado sem internet" do evento: só quando o app marcou `sentOffline`. `receivedAt`
 * é a chegada ao servidor; `fieldTimeAdjusted` diz que a hora do aparelho foi desconsiderada.
 */
export function offlineOf(connection: unknown, receivedAt: Date): WorkOrderOffline | null {
  if (typeof connection !== 'object' || connection === null) return null;
  const { sentOffline, fieldTimeAdjusted } = connection as Record<string, unknown>;
  if (sentOffline !== true) return null;
  return { receivedAt: receivedAt.toISOString(), fieldTimeAdjusted: fieldTimeAdjusted === true };
}
