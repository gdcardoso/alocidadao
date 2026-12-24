import type { AgentWorkOrderDetail } from '@alocidadao/shared';
import type { AppDb } from '../offline/outbox-schema';

// Fotos do cidadão guardadas no aparelho (tabela `agent_photos`, versão 4 do banco), para a
// atividade abrir completa sem internet (#22). Sem nada nativo: os arquivos vêm por `PhotoFiles`.

/** Pasta das fotos guardadas, dentro de `Paths.document`. */
export const AGENT_PHOTOS_DIR = 'agent-photos';

/** Id usado como nome de pasta ou arquivo: só letras, números e hífen. */
export const safeName = (id: string) => id.replace(/[^A-Za-z0-9-]/g, '_');

/**
 * Caminho da foto dentro de `agent-photos` (`<woId>/<photoId>.jpg`). É o que o banco guarda: a
 * URI absoluta sai daqui na hora, porque o caminho do app pode mudar numa atualização (iOS).
 */
export const photoPath = (workOrderId: string, photoId: string) =>
  `${safeName(workOrderId)}/${safeName(photoId)}.jpg`;

/**
 * Quantas fotos do cidadão o aparelho guarda por atividade (techspec: limite de espaço). O detalhe
 * traz até 3 por relato e uma ocorrência pode ter muitos relatos; a capa e as primeiras bastam para
 * achar o local sem internet. As demais abrem pela URL quando houver sinal.
 */
export const OFFLINE_PHOTOS_PER_WORK_ORDER = 3;

/** As fotos que ficam no aparelho: as primeiras do detalhe, na ordem em que a tela mostra. */
export const offlinePhotos = (detail: AgentWorkOrderDetail) =>
  detail.photos.slice(0, OFFLINE_PHOTOS_PER_WORK_ORDER);

/**
 * Arquivos das fotos guardadas, por caminho relativo (`photoPath`). No app:
 * `Paths.document/agent-photos/<woId>/<photoId>.jpg`.
 */
export interface PhotoFiles {
  /**
   * Baixa a foto para `path` e devolve o tamanho. Falha rejeita e não deixa arquivo pela
   * metade no lugar.
   */
  download(url: string, path: string): Promise<{ bytes: number }>;
  exists(path: string): boolean;
  /** URI local do arquivo, para a tela. */
  uri(path: string): string;
  /** Apaga um arquivo (ausente: nada a fazer). */
  deleteFile(path: string): void;
  /** Apaga a pasta de uma atividade, pelo nome (`safeName`) (ausente: nada a fazer). */
  deleteFolder(folder: string): void;
  /** Pastas de atividade que existem no aparelho (inclusive as que o banco não conhece). */
  listFolders(): string[];
}

export interface AgentPhotoCache {
  /**
   * Guarda as fotos do detalhe que ainda não estão no aparelho e apaga as que saíram dele.
   * `complete`: todas as fotos estão guardadas (foto sem `id`, de servidor antigo, não é).
   */
  sync(detail: AgentWorkOrderDetail): Promise<{ complete: boolean }>;
  localUri(workOrderId: string, photoId: string): Promise<string | null>;
  /** Apaga as fotos das atividades que não estão em `workOrderIds`. */
  keepOnly(workOrderIds: readonly string[]): Promise<void>;
}

interface PhotoRow {
  photo_id: string;
  work_order_id: string;
}

/**
 * Muda a cada limpeza total (saída da conta). Um `sync` que começou antes não grava depois:
 * a foto baixada no meio do caminho é apagada. Vale para todas as instâncias do cache.
 */
let generation = 0;

/** Saída da conta: os `sync` em andamento param de gravar. */
export function bumpPhotoGeneration(): void {
  generation++;
}

/** `sync` em andamento por atividade: o refresh e o detalhe aberto não baixam a mesma foto juntos. */
const syncing = new Map<string, Promise<{ complete: boolean }>>();

/** Uma falha de arquivo (preso, já apagado) não pode travar a limpeza: registra e segue. */
function tryDelete(run: () => void, what: string): void {
  try {
    run();
  } catch (error) {
    console.warn('Falha ao apagar foto guardada', what, error);
  }
}

export class SqliteAgentPhotoCache implements AgentPhotoCache {
  constructor(
    private readonly db: AppDb,
    private readonly files: PhotoFiles,
    private readonly now: () => number = Date.now,
  ) {}

  private rowsOf(workOrderId: string): Promise<PhotoRow[]> {
    return this.db.getAllAsync<PhotoRow>(
      'SELECT photo_id, work_order_id FROM agent_photos WHERE work_order_id = ?',
      [workOrderId],
    );
  }

  sync(detail: AgentWorkOrderDetail): Promise<{ complete: boolean }> {
    const running = syncing.get(detail.id);
    if (running) return running;
    const run = this.syncNow(detail).finally(() => syncing.delete(detail.id));
    syncing.set(detail.id, run);
    return run;
  }

  private async syncNow(detail: AgentWorkOrderDetail): Promise<{ complete: boolean }> {
    const startedGeneration = generation;
    const rows = new Set((await this.rowsOf(detail.id)).map((row) => row.photo_id));
    const wanted = new Set<string>();
    let complete = true;

    for (const photo of offlinePhotos(detail)) {
      if (generation !== startedGeneration) return { complete: false };
      if (!photo.id) {
        complete = false;
        continue;
      }
      wanted.add(photo.id);
      const path = photoPath(detail.id, photo.id);
      if (rows.has(photo.id) && this.files.exists(path)) continue;
      try {
        const { bytes } = await this.files.download(photo.url, path);
        if (generation !== startedGeneration) {
          // A conta saiu durante o download: a foto não fica.
          tryDelete(() => this.files.deleteFile(path), photo.id);
          return { complete: false };
        }
        await this.db.runAsync(
          `INSERT INTO agent_photos (photo_id, work_order_id, path, bytes, saved_at)
           VALUES (?, ?, ?, ?, ?)
           ON CONFLICT (photo_id) DO UPDATE SET
             work_order_id = excluded.work_order_id,
             path = excluded.path,
             bytes = excluded.bytes,
             saved_at = excluded.saved_at`,
          [photo.id, detail.id, path, bytes, this.now()],
        );
      } catch (error) {
        // Sem a foto, a atividade ainda não abre completa sem internet; a próxima atualização tenta.
        complete = false;
        console.warn('Falha ao guardar a foto da atividade', detail.id, photo.id, error);
      }
    }

    // A foto que saiu do detalhe (o gestor tirou, o relato foi apagado) sai do aparelho.
    for (const photoId of rows) {
      if (wanted.has(photoId)) continue;
      tryDelete(() => this.files.deleteFile(photoPath(detail.id, photoId)), photoId);
      await this.db.runAsync('DELETE FROM agent_photos WHERE photo_id = ?', [photoId]);
    }
    return { complete };
  }

  async localUri(workOrderId: string, photoId: string): Promise<string | null> {
    return (await this.localUris(workOrderId)).get(photoId) ?? null;
  }

  /** URIs locais das fotos da atividade que ainda têm arquivo, por id da foto. */
  async localUris(workOrderId: string): Promise<Map<string, string>> {
    const uris = new Map<string, string>();
    for (const row of await this.rowsOf(workOrderId)) {
      const path = photoPath(workOrderId, row.photo_id);
      if (this.files.exists(path)) uris.set(row.photo_id, this.files.uri(path));
    }
    return uris;
  }

  /** Ids das fotos guardadas e com arquivo, por atividade (quais atividades estão prontas). */
  async savedIds(): Promise<Map<string, Set<string>>> {
    const rows = await this.db.getAllAsync<PhotoRow>(
      'SELECT photo_id, work_order_id FROM agent_photos',
      [],
    );
    const byWorkOrder = new Map<string, Set<string>>();
    for (const row of rows) {
      if (!this.files.exists(photoPath(row.work_order_id, row.photo_id))) continue;
      const ids = byWorkOrder.get(row.work_order_id) ?? new Set<string>();
      ids.add(row.photo_id);
      byWorkOrder.set(row.work_order_id, ids);
    }
    return byWorkOrder;
  }

  /**
   * Apaga as fotos das atividades fora de `workOrderIds`: as linhas do banco e também as pastas
   * que o banco não conhece (download interrompido, app fechado antes de gravar a linha).
   */
  async keepOnly(workOrderIds: readonly string[]): Promise<void> {
    const keep = new Set(workOrderIds.map(safeName));
    const rows = await this.db.getAllAsync<{ work_order_id: string }>(
      'SELECT DISTINCT work_order_id FROM agent_photos',
      [],
    );
    for (const { work_order_id: id } of rows) {
      if (keep.has(safeName(id))) continue;
      await this.db.runAsync('DELETE FROM agent_photos WHERE work_order_id = ?', [id]);
    }
    let folders: string[] = [];
    try {
      folders = this.files.listFolders();
    } catch (error) {
      console.warn('Falha ao listar as fotos guardadas', error);
    }
    for (const folder of folders) {
      if (!keep.has(folder)) tryDelete(() => this.files.deleteFolder(folder), folder);
    }
  }

  /** Apaga todas as fotos guardadas e para os `sync` em andamento. */
  async clear(): Promise<void> {
    bumpPhotoGeneration();
    await this.keepOnly([]);
  }
}

/**
 * Atividade pronta para abrir sem internet: tem o detalhe e todas as fotos dele guardadas (foto
 * sem `id`, de servidor antigo, nunca fica guardada).
 */
export function isOfflineReady(
  detail: AgentWorkOrderDetail | null,
  saved: ReadonlySet<string> | undefined,
): boolean {
  if (!detail) return false;
  return offlinePhotos(detail).every(
    (photo) => photo.id !== undefined && (saved?.has(photo.id) ?? false),
  );
}
