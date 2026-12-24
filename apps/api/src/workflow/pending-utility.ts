import { schema, type Transaction } from '@alocidadao/db';
import { and, desc, eq, isNull, ne, or } from 'drizzle-orm';

const { statusEvents } = schema;

/**
 * Observação do gestor para quem relatou na entrada mais recente da ocorrência em
 * `pending_utility` (o comentário do evento da ocorrência, que o motor só grava em transição
 * visível). Relatos que entram depois, ou são juntados, recebem o mesmo texto no histórico (#14).
 */
export async function pendingUtilityNote(
  tx: Transaction,
  tenantId: string,
  occurrenceId: string,
): Promise<string | null> {
  const [entry] = await tx
    .select({ comment: statusEvents.comment })
    .from(statusEvents)
    .where(
      and(
        eq(statusEvents.tenantId, tenantId),
        eq(statusEvents.occurrenceId, occurrenceId),
        isNull(statusEvents.requestId),
        isNull(statusEvents.workOrderId),
        eq(statusEvents.toStatus, 'pending_utility'),
        // Só a entrada: reclassificar sem trocar de fluxo grava pendente → pendente com a
        // justificativa interna, que não é para quem relatou.
        or(isNull(statusEvents.fromStatus), ne(statusEvents.fromStatus, 'pending_utility')),
      ),
    )
    .orderBy(desc(statusEvents.createdAt), desc(statusEvents.id))
    .limit(1);
  return entry?.comment ?? null;
}
