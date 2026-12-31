import { withContext, type Database } from '@alocidadao/db';
import {
  STATION_QUEUE_LIMIT,
  resolveQueueSort,
  type IconGroup,
  type UtilityPendingQuery,
  type UtilityPendingResponse,
} from '@alocidadao/shared';
import { sql } from 'drizzle-orm';
import { occurrenceDepartmentScope, panelDbContext, type PanelIdentity } from './member.js';
import { queueOrderSql } from './queue-order.js';
import { statusSinceSql } from './occurrences.js';

/**
 * Aba "Concessionária" (#14): ocorrências `pending_utility` no alcance, mais antigas na pendência
 * primeiro, até `STATION_QUEUE_LIMIT`, com o total real. `pendingSince` é a entrada na etapa;
 * sem instância aberta, a entrada no status (`statusSinceSql`, a regra de "Em atendimento"). Protocolo e endereço são os da solicitação
 * não cancelada mais antiga. Sem dados de cidadão.
 */
export async function loadUtilityPending(
  db: Database,
  identity: PanelIdentity,
  query: UtilityPendingQuery = {},
): Promise<UtilityPendingResponse> {
  return withContext(db, panelDbContext(identity), async (tx) => {
    const { rows } = await tx.execute<{
      occurrence_id: string;
      protocol: string;
      category_id: string;
      category_name: string;
      icon: string | null;
      icon_group: IconGroup;
      address: string | null;
      department_name: string | null;
      pending_since_ms: number;
      opened_at_ms: number;
      request_count: number;
      total: string;
    }>(sql`
      SELECT list.*, count(*) OVER () AS total FROM (
        SELECT
          occurrences.id AS occurrence_id,
          oldest.protocol,
          categories.id AS category_id,
          categories.name AS category_name,
          categories.icon,
          categories.icon_group,
          oldest.address,
          d.name AS department_name,
          (extract(epoch FROM coalesce(ow.entered_at, ${statusSinceSql()})) * 1000)::float8
            AS pending_since_ms,
          (extract(epoch FROM oldest.opened_at) * 1000)::float8 AS opened_at_ms,
          oldest.request_count
        FROM occurrences
        JOIN categories
          ON categories.tenant_id = occurrences.tenant_id
          AND categories.id = occurrences.category_id
        LEFT JOIN occurrence_workflows ow
          ON ow.tenant_id = occurrences.tenant_id
          AND ow.occurrence_id = occurrences.id
          AND ow.closed_at IS NULL
        LEFT JOIN departments d
          ON d.tenant_id = occurrences.tenant_id
          AND d.id = coalesce(ow.current_department_id, categories.department_id)
        CROSS JOIN LATERAL (
          SELECT r.protocol, r.address, r.created_at AS opened_at, count(*) OVER ()::int AS request_count
          FROM requests r
          WHERE r.tenant_id = occurrences.tenant_id
            AND r.occurrence_id = occurrences.id
            AND r.status <> 'cancelled'
          ORDER BY r.created_at, r.id
          LIMIT 1
        ) oldest
        WHERE occurrences.tenant_id = ${identity.tenantId}
          AND occurrences.status = 'pending_utility'
          AND ${occurrenceDepartmentScope(identity) ?? sql`true`}
      ) list
      ORDER BY ${queueOrderSql(resolveQueueSort(query), {
        opened: sql.raw('opened_at_ms'),
        protocol: sql.raw('protocol'),
        id: sql.raw('occurrence_id'),
      })}
      LIMIT ${STATION_QUEUE_LIMIT}
    `);
    return {
      total: rows.length === 0 ? 0 : Number(rows[0]!.total),
      items: rows.map((row) => ({
        occurrenceId: row.occurrence_id,
        protocol: row.protocol,
        categoryId: row.category_id,
        categoryName: row.category_name,
        icon: row.icon,
        iconGroup: row.icon_group,
        address: row.address,
        departmentName: row.department_name,
        pendingSince: new Date(row.pending_since_ms).toISOString(),
        openedAt: new Date(row.opened_at_ms).toISOString(),
        requestCount: Number(row.request_count),
      })),
    };
  });
}
