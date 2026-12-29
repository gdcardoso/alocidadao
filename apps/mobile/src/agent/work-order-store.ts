import type { AgentWorkOrderCard, AgentWorkOrderDetail } from '@alocidadao/shared';
import type { AppDb } from '../offline/outbox-schema';
import { seenKey } from './agent-view';
import { OFFLINE_PHOTOS_PER_WORK_ORDER, type SqliteAgentPhotoCache } from './photo-cache';

/** O que o cache das atividades usa das fotos guardadas. */
export type StoredPhotos = Pick<SqliteAgentPhotoCache, 'keepOnly' | 'savedIds' | 'clear'>;

// Cache das atividades do agente no SQLite (tabelas da versão 3 do banco), sem nada nativo.

interface CardRow {
  card_json: string;
}

interface DetailRow {
  detail_json: string | null;
}

/** JSON gravado pelo app; linha estragada vira `null` (some do cache em vez de travar a lista). */
function parse<T>(json: string | null): T | null {
  if (json === null) return null;
  try {
    return JSON.parse(json) as T;
  } catch {
    return null;
  }
}

/**
 * Detalhe guardado antes do catálogo de atividades: os relatos não têm problema, respostas nem
 * anonimato. Completa com os padrões do schema, para a tela abrir igual sem rede (RF-38).
 */
export function withOpeningDefaults(detail: AgentWorkOrderDetail): AgentWorkOrderDetail {
  return {
    ...detail,
    reports: (detail.reports ?? []).map((report) => ({
      ...report,
      problem: report.problem ?? null,
      answers: report.answers ?? [],
      anonymous: report.anonymous ?? false,
    })),
  };
}

/** `prune: false`: quem chama apaga as fotos que sobraram depois (`prunePhotos`). */
interface PruneOption {
  prune?: boolean;
}

/** Atividades do agente (de todas as prefeituras) e as que ele já abriu neste aparelho. */
export class AgentWorkOrderStore {
  /** `photos`: as fotos do cidadão guardadas, que saem junto com a atividade (#22). */
  constructor(
    private readonly db: AppDb,
    private readonly now: () => number = Date.now,
    private readonly photos: StoredPhotos | null = null,
  ) {}

  /**
   * As fotos guardadas acompanham o cache: as das atividades que saíram são apagadas. Lê todos
   * os ids e as pastas do disco: a atualização da lista chama uma vez só, no fim (P8).
   */
  async prunePhotos(): Promise<void> {
    if (!this.photos) return;
    const rows = await this.db.getAllAsync<{ id: string }>('SELECT id FROM agent_work_orders', []);
    await this.photos.keepOnly(rows.map((row) => row.id));
  }

  /**
   * Troca os cartões da prefeitura pelos da lista do servidor. O detalhe já baixado de uma
   * atividade que continua fica; o das que saíram vai junto.
   */
  async replaceTenant(
    tenantId: string,
    cards: readonly AgentWorkOrderCard[],
    { prune = true }: PruneOption = {},
  ): Promise<void> {
    const at = this.now();
    await this.db.withTransactionAsync(async () => {
      const keep = cards.map((card) => card.id);
      await this.db.runAsync(
        `DELETE FROM agent_work_orders WHERE tenant_id = ? AND id NOT IN (${keep.map(() => '?').join(', ')})`,
        [tenantId, ...keep],
      );
      for (const card of cards) {
        await this.db.runAsync(
          `INSERT INTO agent_work_orders (id, tenant_id, card_json, detail_json, updated_at)
           VALUES (?, ?, ?, NULL, ?)
           ON CONFLICT (id) DO UPDATE SET
             tenant_id = excluded.tenant_id,
             card_json = excluded.card_json,
             updated_at = excluded.updated_at`,
          [card.id, tenantId, JSON.stringify(card), at],
        );
      }
    });
    if (prune) await this.prunePhotos();
  }

  /**
   * Deixa no aparelho só as atividades das prefeituras em que a pessoa ainda é agente
   * (`me.agentTenants`). Sem nenhuma, apaga tudo, inclusive as já abertas: quem saiu da
   * prefeitura, ou cuja prefeitura saiu do sistema, não guarda mais dados dela.
   */
  async keepOnlyAgentTenants(tenantIds: readonly string[]): Promise<void> {
    if (tenantIds.length === 0) await this.clear();
    else await this.keepTenants(tenantIds);
  }

  /** Apaga as prefeituras em que o agente não está mais. */
  async keepTenants(
    tenantIds: readonly string[],
    { prune = true }: PruneOption = {},
  ): Promise<void> {
    await this.db.runAsync(
      `DELETE FROM agent_work_orders WHERE tenant_id NOT IN (${tenantIds.map(() => '?').join(', ')})`,
      [...tenantIds],
    );
    if (prune) await this.prunePhotos();
  }

  /** Quando o cache recebeu dados do servidor pela última vez (ms); `null` vazio. */
  async lastUpdatedAt(): Promise<number | null> {
    const row = await this.db.getFirstAsync<{ at: number | null }>(
      'SELECT MAX(updated_at) AS at FROM agent_work_orders',
      [],
    );
    return row?.at ?? null;
  }

  async list(): Promise<AgentWorkOrderCard[]> {
    const rows = await this.db.getAllAsync<CardRow>(
      'SELECT card_json FROM agent_work_orders ORDER BY id',
      [],
    );
    return rows
      .map((row) => parse<AgentWorkOrderCard>(row.card_json))
      .filter((card): card is AgentWorkOrderCard => card !== null);
  }

  /** Guarda o detalhe; o cartão também fica com os dados dele, que são os mais novos. */
  async saveDetail(detail: AgentWorkOrderDetail): Promise<void> {
    const card: AgentWorkOrderCard = {
      id: detail.id,
      tenantId: detail.tenantId,
      status: detail.status,
      protocol: detail.protocol,
      categoryName: detail.categoryName,
      categoryIcon: detail.categoryIcon,
      categoryGroup: detail.categoryGroup,
      // Catálogo de atividades: o problema do cartão também sai do cache sem conexão.
      ...(detail.problemName !== undefined ? { problemName: detail.problemName } : {}),
      address: detail.address,
      location: detail.location,
      teamName: detail.teamName,
      reportCount: detail.reportCount,
      dueAt: detail.dueAt,
      assignedAt: detail.assignedAt,
      statusChangedAt: detail.statusChangedAt,
      // Roteiro (#13): o bloco da lista sai do cache também sem conexão.
      ...(detail.route !== undefined ? { route: detail.route } : {}),
      // Retorno de contestação (M03): o detalhe traz a contestação; sem ela, não é retorno.
      ...(detail.contest !== undefined ? { contested: detail.contest !== null } : {}),
    };
    await this.db.runAsync(
      `INSERT INTO agent_work_orders (id, tenant_id, card_json, detail_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT (id) DO UPDATE SET
         tenant_id = excluded.tenant_id,
         card_json = excluded.card_json,
         detail_json = excluded.detail_json,
         updated_at = excluded.updated_at`,
      [detail.id, detail.tenantId, JSON.stringify(card), JSON.stringify(detail), this.now()],
    );
  }

  async detail(id: string): Promise<AgentWorkOrderDetail | null> {
    const row = await this.db.getFirstAsync<DetailRow>(
      'SELECT detail_json FROM agent_work_orders WHERE id = ?',
      [id],
    );
    const detail = row ? parse<AgentWorkOrderDetail>(row.detail_json) : null;
    return detail ? withOpeningDefaults(detail) : null;
  }

  /** Tira a atividade do cache (ex.: o detalhe deu 404: concluída, cancelada ou de outra equipe). */
  async remove(id: string, { prune = true }: PruneOption = {}): Promise<void> {
    await this.db.runAsync('DELETE FROM agent_work_orders WHERE id = ?', [id]);
    if (prune) await this.prunePhotos();
  }

  /**
   * Atividades prontas para abrir sem internet: com o detalhe e todas as fotos dele guardadas
   * (#22). Sem o cache de fotos, só as que não têm foto.
   */
  async offlineReadyIds(): Promise<Set<string>> {
    // Só os ids das fotos que contam, tirados pelo SQLite: ler o detalhe inteiro (com os relatos)
    // de cada atividade no JS, a cada volta para a lista, travava a troca de tela (P4).
    const [rows, saved] = await Promise.all([
      this.db.getAllAsync<{ id: string; photo_id: string | null; has_photo: number }>(
        `SELECT w.id AS id,
                json_extract(p.value, '$.id') AS photo_id,
                p.key IS NOT NULL AS has_photo
           FROM agent_work_orders w
           LEFT JOIN json_each(w.detail_json, '$.photos') p ON p.key < ?
          WHERE w.detail_json IS NOT NULL AND json_valid(w.detail_json)`,
        [OFFLINE_PHOTOS_PER_WORK_ORDER],
      ),
      this.photos ? this.photos.savedIds() : Promise.resolve(new Map<string, Set<string>>()),
    ]);
    const ready = new Map<string, boolean>();
    for (const row of rows) {
      const ok =
        !row.has_photo ||
        (row.photo_id !== null && (saved.get(row.id)?.has(row.photo_id) ?? false));
      ready.set(row.id, (ready.get(row.id) ?? true) && ok);
    }
    return new Set([...ready].filter(([, ok]) => ok).map(([id]) => id));
  }

  /** O agente abriu a atividade com esta atribuição: ela deixa de ser "Nova". */
  async markSeen(id: string, assignedAt: string): Promise<void> {
    await this.db.runAsync('INSERT OR IGNORE INTO agent_seen (key) VALUES (?)', [
      seenKey({ id, assignedAt }),
    ]);
  }

  async seenKeys(): Promise<Set<string>> {
    const rows = await this.db.getAllAsync<{ key: string }>('SELECT key FROM agent_seen', []);
    return new Set(rows.map((row) => row.key));
  }

  /** Apaga o cache e as atividades vistas (saída da conta). */
  async clear(): Promise<void> {
    await this.db.withTransactionAsync(async () => {
      await this.db.runAsync('DELETE FROM agent_work_orders', []);
      await this.db.runAsync('DELETE FROM agent_seen', []);
    });
    await this.photos?.clear();
  }
}
