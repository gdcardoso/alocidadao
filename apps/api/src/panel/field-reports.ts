import { schema, withContext, type Database, type Transaction } from '@alocidadao/db';
import type { FieldReportDismissResult, FieldReportView } from '@alocidadao/shared';
import { and, asc, desc, eq, inArray, isNull } from 'drizzle-orm';
import type { Storage } from '../storage/s3.js';
import { occurrenceDepartmentScope, panelDbContext, type PanelIdentity } from './member.js';
import { parseImpedimentReason } from './work-order-sql.js';

const { fieldReports, occurrences, categories, photos, teams, users } = schema;

/** Validade dos links das fotos do registro. */
const PHOTO_URL_SECONDS = 15 * 60;

/**
 * Registros de campo não dispensados da ocorrência (#22), do mais recente para o mais antigo,
 * com nome do agente e da equipe e as fotos. O alcance já foi conferido por quem chama (a
 * ocorrência foi lida com o escopo do painel). Sem `storage`, as fotos saem com `url` vazia.
 */
export async function loadFieldReports(
  tx: Transaction,
  occurrenceId: string,
  storage: Storage | undefined,
): Promise<FieldReportView[]> {
  const rows = await tx
    .select({
      id: fieldReports.id,
      workOrderId: fieldReports.workOrderId,
      action: fieldReports.action,
      note: fieldReports.note,
      impedimentReason: fieldReports.impedimentReason,
      occurredAt: fieldReports.occurredAt,
      receivedAt: fieldReports.createdAt,
      agentName: users.name,
      teamName: teams.name,
      workOrderStatus: fieldReports.workOrderStatus,
      connection: fieldReports.connection,
    })
    .from(fieldReports)
    .innerJoin(teams, eq(teams.id, fieldReports.teamId))
    // O agente pode ter saído da prefeitura e ficado invisível (RLS de users): nome genérico.
    .leftJoin(users, eq(users.id, fieldReports.agentUserId))
    .where(and(eq(fieldReports.occurrenceId, occurrenceId), isNull(fieldReports.dismissedAt)))
    .orderBy(desc(fieldReports.occurredAt), desc(fieldReports.id));
  if (rows.length === 0) return [];

  const photoRows = await tx
    .select({
      id: photos.id,
      fieldReportId: photos.fieldReportId,
      storageKey: photos.storageKey,
      createdAt: photos.createdAt,
    })
    .from(photos)
    .where(
      inArray(
        photos.fieldReportId,
        rows.map((row) => row.id),
      ),
    )
    .orderBy(asc(photos.createdAt), asc(photos.id));

  return Promise.all(
    rows.map(async ({ connection, ...row }) => ({
      ...row,
      fieldTimeAdjusted:
        (connection as { fieldTimeAdjusted?: unknown } | null)?.fieldTimeAdjusted === true,
      impedimentReason: parseImpedimentReason(row.impedimentReason),
      occurredAt: row.occurredAt.toISOString(),
      receivedAt: row.receivedAt.toISOString(),
      agentName: row.agentName ?? 'Agente',
      photos: await Promise.all(
        photoRows
          .filter((photo) => photo.fieldReportId === row.id)
          .map(async (photo) => ({
            id: photo.id,
            url: storage ? await storage.presignGet(photo.storageKey, PHOTO_URL_SECONDS) : '',
            takenAt: photo.createdAt.toISOString(),
          })),
      ),
    })),
  );
}

export type DismissResult =
  { ok: FieldReportDismissResult; changed: boolean } | { error: 'field_report_not_found' };

/**
 * Dispensa o registro de campo: o gestor viu e não há o que fazer. Só no alcance do painel (a
 * secretaria responsável pela ocorrência); repetir devolve a dispensa já feita, sem mudar nada.
 */
export function dismissFieldReport(
  db: Database,
  identity: PanelIdentity,
  id: string,
): Promise<DismissResult> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const [found] = await tx
      .select({ id: fieldReports.id, dismissedAt: fieldReports.dismissedAt })
      .from(fieldReports)
      .innerJoin(occurrences, eq(occurrences.id, fieldReports.occurrenceId))
      .innerJoin(categories, eq(categories.id, occurrences.categoryId))
      .where(and(eq(fieldReports.id, id), occurrenceDepartmentScope(identity)))
      .for('update', { of: fieldReports });
    if (!found) return { error: 'field_report_not_found' as const };
    if (found.dismissedAt) {
      return { ok: { id: found.id, dismissedAt: found.dismissedAt.toISOString() }, changed: false };
    }
    const [updated] = await tx
      .update(fieldReports)
      .set({ dismissedAt: new Date(), dismissedBy: identity.userId })
      .where(eq(fieldReports.id, found.id))
      .returning({ id: fieldReports.id, dismissedAt: fieldReports.dismissedAt });
    return {
      ok: { id: updated!.id, dismissedAt: updated!.dismissedAt!.toISOString() },
      changed: true,
    };
  });
}
