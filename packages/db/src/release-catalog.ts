import { BURACO_TEMPLATE_NAME, SEED_ACTIVITIES, catalogNameKey } from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import type { Transaction } from './client.js';
import { activities, categories, departmentCatalog, departments } from './schema.js';

/**
 * Libera para uma prefeitura as atividades do catálogo da planilha (`origin = 'base'`). Usada
 * pelo seed de desenvolvimento e pelo script `db:release:test-tenants` (RF-42). Idempotente:
 * a liberação ligada fica como está, a retirada é religada e só a que falta é criada.
 *
 * Roda com o dono do banco, dentro do contexto da prefeitura (`app.tenant_id`).
 */
export interface ReleaseCatalogOptions {
  /**
   * `fixed`: tudo na mesma secretaria (a demo). `suggested`: a secretaria sugerida na planilha,
   * ligada na prefeitura se ainda não estiver, e o workflow do modelo "Buraco na via" em
   * Pavimentação e Vias quando a prefeitura o tiver publicado (RF-41).
   */
  departments: { mode: 'fixed'; departmentId: string } | { mode: 'suggested' };
  deadlineDays?: number;
}

export interface ReleaseCatalogResult {
  released: number;
  reactivated: number;
  unchanged: number;
  linkedDepartments: string[];
}

/** Atividade que fica com o workflow aplicado do modelo "Buraco na via" (RF-41). */
export const PAVING_ACTIVITY_NAME = 'Pavimentação e Vias';

const suggestedDepartment = new Map(
  SEED_ACTIVITIES.map((activity) => [catalogNameKey(activity.name), activity.department]),
);

/** Secretaria do catálogo ligada na prefeitura: reaproveita, religa ou liga. */
async function ensureLinkedDepartment(
  tx: Transaction,
  tenantId: string,
  catalogName: string,
  linked: string[],
): Promise<string> {
  const [entry] = await tx
    .select({ id: departmentCatalog.id, active: departmentCatalog.active })
    .from(departmentCatalog)
    .where(eq(departmentCatalog.nameKey, catalogNameKey(catalogName)))
    .limit(1);
  if (!entry?.active) {
    throw new Error(`Secretaria "${catalogName}" ausente ou desativada no catálogo de secretarias`);
  }
  const [current] = await tx
    .select({ id: departments.id, active: departments.active })
    .from(departments)
    .where(and(eq(departments.tenantId, tenantId), eq(departments.catalogId, entry.id)))
    .limit(1);
  if (current?.active) return current.id;
  if (current) {
    await tx
      .update(departments)
      .set({ active: true })
      .where(and(eq(departments.tenantId, tenantId), eq(departments.id, current.id)));
    linked.push(catalogName);
    return current.id;
  }
  const [row] = await tx
    .insert(departments)
    // O nome vem do catálogo (gatilho departments_sync_catalog).
    .values({ tenantId, catalogId: entry.id, name: entry.id })
    .returning({ id: departments.id });
  linked.push(catalogName);
  return row!.id;
}

/** Workflow publicado da prefeitura aplicado a partir do modelo "Buraco na via". */
async function pavingWorkflow(tx: Transaction, tenantId: string): Promise<string | null> {
  const result = await tx.execute<{ id: string }>(sql`
    SELECT w.id FROM workflows w
    JOIN workflow_template_versions tv ON tv.id = w.source_template_version_id
    JOIN workflow_templates t ON t.id = tv.template_id
    WHERE w.tenant_id = ${tenantId}
      AND department_name_key(t.name) = department_name_key(${BURACO_TEMPLATE_NAME})
      AND EXISTS (
        SELECT 1 FROM workflow_versions v
        WHERE v.tenant_id = w.tenant_id AND v.workflow_id = w.id AND v.status = 'published'
      )
    ORDER BY w.created_at
    LIMIT 1
  `);
  return result.rows[0]?.id ?? null;
}

export async function releaseCatalog(
  tx: Transaction,
  tenantId: string,
  options: ReleaseCatalogOptions,
): Promise<ReleaseCatalogResult> {
  const deadlineDays = options.deadlineDays ?? 7;
  const result: ReleaseCatalogResult = {
    released: 0,
    reactivated: 0,
    unchanged: 0,
    linkedDepartments: [],
  };
  const catalog = await tx
    .select({ id: activities.id, name: activities.name, nameKey: activities.nameKey })
    .from(activities)
    .where(and(eq(activities.active, true), eq(activities.origin, 'base')))
    .orderBy(activities.nameKey);
  const paving =
    options.departments.mode === 'suggested' ? await pavingWorkflow(tx, tenantId) : null;

  for (const activity of catalog) {
    const [existing] = await tx
      .select({ id: categories.id, active: categories.active })
      .from(categories)
      .where(and(eq(categories.tenantId, tenantId), eq(categories.activityId, activity.id)))
      .limit(1);
    if (existing?.active) {
      result.unchanged += 1;
      continue;
    }

    let departmentId: string;
    if (options.departments.mode === 'fixed') {
      departmentId = options.departments.departmentId;
    } else {
      const suggested = suggestedDepartment.get(activity.nameKey);
      if (!suggested) throw new Error(`Atividade "${activity.name}" sem secretaria sugerida`);
      departmentId = await ensureLinkedDepartment(
        tx,
        tenantId,
        suggested,
        result.linkedDepartments,
      );
    }
    const workflowId = activity.nameKey === catalogNameKey(PAVING_ACTIVITY_NAME) ? paving : null;

    if (existing) {
      await tx
        .update(categories)
        .set({ departmentId, defaultDeadlineDays: deadlineDays, workflowId, active: true })
        .where(and(eq(categories.tenantId, tenantId), eq(categories.id, existing.id)));
      result.reactivated += 1;
    } else {
      await tx.insert(categories).values({
        tenantId,
        activityId: activity.id,
        departmentId,
        defaultDeadlineDays: deadlineDays,
        workflowId,
        // Nome, ícone, cor e raio vêm da atividade (gatilho categories_activity_sync).
        name: '',
      });
      result.released += 1;
    }
  }
  return result;
}
