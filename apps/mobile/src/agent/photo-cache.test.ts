import type { AgentWorkOrderDetail } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { nodeDb } from '../offline/node-db';
import { migrateOutbox } from '../offline/outbox-schema';
import { refreshAgentWorkOrders } from './agent-refresh';
import { toAgentList } from './agent-view';
import {
  OFFLINE_PHOTOS_PER_WORK_ORDER,
  SqliteAgentPhotoCache,
  bumpPhotoGeneration,
  isOfflineReady,
  type PhotoFiles,
} from './photo-cache';
import { TENANT_A, makeCard, makeDetail, wo } from './test-helpers';
import { AgentWorkOrderStore } from './work-order-store';

/** Arquivos em memória: `fail` faz o download daquela URL falhar. */
class FakeFiles implements PhotoFiles {
  files = new Map<string, number>();
  downloads: string[] = [];
  fail = new Set<string>();
  /** Pastas no disco que o banco não conhece (download interrompido). */
  strayFolders = new Set<string>();
  async download(url: string, path: string) {
    if (this.fail.has(url)) throw new Error('offline');
    this.downloads.push(url);
    this.files.set(path, 1000);
    return { bytes: 1000 };
  }
  exists(path: string) {
    return this.files.has(path);
  }
  uri(path: string) {
    return `file:///docs/agent-photos/${path}`;
  }
  deleteFile(path: string) {
    this.files.delete(path);
  }
  deleteFolder(folder: string) {
    this.strayFolders.delete(folder);
    for (const path of this.files.keys()) {
      if (path.startsWith(`${folder}/`)) this.files.delete(path);
    }
  }
  listFolders() {
    return [
      ...new Set([...this.strayFolders, ...[...this.files.keys()].map((p) => p.split('/')[0]!)]),
    ];
  }
}

const photo = (id: string | undefined, url = `https://s/${id}.jpg`) => ({
  ...(id ? { id } : {}),
  url,
  takenAt: '2026-10-20T11:12:00.000Z',
  purpose: 'report' as const,
});

const detailWith = (n: number, photos: AgentWorkOrderDetail['photos']) =>
  makeDetail({ id: wo(n), photos });

async function setup() {
  const db = nodeDb();
  await migrateOutbox(db, async () => null);
  const files = new FakeFiles();
  const photos = new SqliteAgentPhotoCache(db, files, () => 42);
  const store = new AgentWorkOrderStore(db, () => 1, photos);
  return { db, files, photos, store };
}

describe('SqliteAgentPhotoCache (#22)', () => {
  it('baixa e registra as fotos; a segunda vez não baixa de novo', async () => {
    const { db, files, photos } = await setup();
    const detail = detailWith(1, [photo('p1'), photo('p2')]);
    expect(await photos.sync(detail)).toEqual({ complete: true });
    expect(files.downloads).toEqual(['https://s/p1.jpg', 'https://s/p2.jpg']);
    expect(db.raw.prepare('SELECT * FROM agent_photos ORDER BY photo_id').all()).toEqual([
      {
        photo_id: 'p1',
        work_order_id: wo(1),
        path: `${wo(1)}/p1.jpg`,
        bytes: 1000,
        saved_at: 42,
      },
      expect.objectContaining({ photo_id: 'p2' }),
    ]);
    expect(await photos.localUri(wo(1), 'p1')).toBe(`file:///docs/agent-photos/${wo(1)}/p1.jpg`);

    await photos.sync(detail);
    expect(files.downloads).toHaveLength(2);
  });

  it('guarda só as primeiras fotos da atividade; as que passam do limite não contam', async () => {
    const { files, photos } = await setup();
    const detail = detailWith(
      1,
      ['p1', 'p2', 'p3', 'p4', 'p5'].map((id) => photo(id)),
    );
    expect(OFFLINE_PHOTOS_PER_WORK_ORDER).toBe(3);
    expect(await photos.sync(detail)).toEqual({ complete: true });
    expect(files.downloads).toEqual(['https://s/p1.jpg', 'https://s/p2.jpg', 'https://s/p3.jpg']);
    expect(isOfflineReady(detail, (await photos.savedIds()).get(wo(1)))).toBe(true);
  });

  it('falha parcial: complete false, guarda o resto e a próxima vez completa', async () => {
    const { files, photos } = await setup();
    files.fail.add('https://s/p2.jpg');
    const detail = detailWith(1, [photo('p1'), photo('p2')]);
    expect(await photos.sync(detail)).toEqual({ complete: false });
    expect([...(await photos.localUris(wo(1))).keys()]).toEqual(['p1']);

    files.fail.clear();
    expect(await photos.sync(detail)).toEqual({ complete: true });
    expect(files.downloads).toEqual(['https://s/p1.jpg', 'https://s/p2.jpg']);
  });

  it('foto sem id (servidor antigo) não é guardada e a atividade não fica completa', async () => {
    const { files, photos } = await setup();
    expect(await photos.sync(detailWith(1, [photo(undefined, 'https://s/x.jpg')]))).toEqual({
      complete: false,
    });
    expect(files.downloads).toEqual([]);
  });

  it('arquivo que sumiu é baixado de novo; foto que saiu do detalhe é apagada', async () => {
    const { files, photos } = await setup();
    await photos.sync(detailWith(1, [photo('p1'), photo('p2')]));
    files.deleteFile(`${wo(1)}/p1.jpg`);
    expect(await photos.localUri(wo(1), 'p1')).toBeNull();

    await photos.sync(detailWith(1, [photo('p1')]));
    expect(files.downloads).toEqual(['https://s/p1.jpg', 'https://s/p2.jpg', 'https://s/p1.jpg']);
    expect([...(await photos.localUris(wo(1))).keys()]).toEqual(['p1']);
    expect(files.exists(`${wo(1)}/p2.jpg`)).toBe(false);
  });

  it('keepOnly apaga arquivos e linhas das atividades que saíram', async () => {
    const { db, files, photos } = await setup();
    await photos.sync(detailWith(1, [photo('p1')]));
    await photos.sync(detailWith(2, [photo('p2')]));
    await photos.keepOnly([wo(2)]);
    expect([...files.files.keys()]).toEqual([`${wo(2)}/p2.jpg`]);
    expect(db.raw.prepare('SELECT photo_id FROM agent_photos').all()).toEqual([{ photo_id: 'p2' }]);
  });

  it('keepOnly apaga também as pastas que o banco não conhece', async () => {
    const { files, photos } = await setup();
    await photos.sync(detailWith(1, [photo('p1')]));
    files.strayFolders.add(wo(9));
    await photos.keepOnly([wo(1)]);
    expect(files.listFolders()).toEqual([wo(1)]);
  });

  it('a saída da conta no meio do download: a foto baixada não fica', async () => {
    const { db, files, photos } = await setup();
    const download = files.download.bind(files);
    files.download = async (url, path) => {
      const result = await download(url, path);
      bumpPhotoGeneration();
      return result;
    };
    expect(await photos.sync(detailWith(1, [photo('p1'), photo('p2')]))).toEqual({
      complete: false,
    });
    expect(files.files.size).toBe(0);
    expect(files.downloads).toEqual(['https://s/p1.jpg']);
    expect(db.raw.prepare('SELECT * FROM agent_photos').all()).toEqual([]);
  });

  it('foto cujo arquivo sumiu não conta como guardada', async () => {
    const { files, photos } = await setup();
    await photos.sync(detailWith(1, [photo('p1')]));
    expect(await photos.savedIds()).toEqual(new Map([[wo(1), new Set(['p1'])]]));
    files.deleteFile(`${wo(1)}/p1.jpg`);
    expect(await photos.savedIds()).toEqual(new Map());
  });

  it('dois sync da mesma atividade ao mesmo tempo baixam uma vez só', async () => {
    const { files, photos } = await setup();
    const detail = detailWith(1, [photo('p1')]);
    const [a, b] = await Promise.all([photos.sync(detail), photos.sync(detail)]);
    expect([a, b]).toEqual([{ complete: true }, { complete: true }]);
    expect(files.downloads).toEqual(['https://s/p1.jpg']);
  });

  it('isOfflineReady: detalhe salvo e todas as fotos guardadas', () => {
    expect(isOfflineReady(null, undefined)).toBe(false);
    expect(isOfflineReady(detailWith(1, []), undefined)).toBe(true);
    expect(isOfflineReady(detailWith(1, [photo('p1')]), new Set(['p1']))).toBe(true);
    expect(isOfflineReady(detailWith(1, [photo('p1'), photo('p2')]), new Set(['p1']))).toBe(false);
    expect(isOfflineReady(detailWith(1, [photo(undefined)]), new Set())).toBe(false);
  });
});

describe('cache das atividades com as fotos (#22)', () => {
  it('remove, keepTenants, a troca da lista e clear levam as fotos junto', async () => {
    const { files, photos, store } = await setup();
    for (const n of [1, 2, 3]) {
      await store.saveDetail(detailWith(n, [photo(`p${n}`)]));
      await photos.sync(detailWith(n, [photo(`p${n}`)]));
    }
    await store.remove(wo(1));
    expect(files.exists(`${wo(1)}/p1.jpg`)).toBe(false);

    await store.replaceTenant(TENANT_A, [makeCard({ id: wo(2) })]);
    expect([...files.files.keys()]).toEqual([`${wo(2)}/p2.jpg`]);

    await store.keepTenants(['outra-prefeitura']);
    expect(files.files.size).toBe(0);

    await store.saveDetail(detailWith(4, [photo('p4')]));
    await photos.sync(detailWith(4, [photo('p4')]));
    await store.clear();
    expect(files.files.size).toBe(0);
    expect(await photos.savedIds()).toEqual(new Map());
  });

  it('a atualização baixa as fotos e a lista mostra quais ainda não estão prontas', async () => {
    const { files, photos, store } = await setup();
    const cards = [makeCard({ id: wo(1) }), makeCard({ id: wo(2) }), makeCard({ id: wo(3) })];
    const details: Record<string, AgentWorkOrderDetail> = {
      [wo(1)]: detailWith(1, [photo('p1')]),
      [wo(2)]: detailWith(2, [photo('p2')]),
      [wo(3)]: detailWith(3, []),
    };
    files.fail.add('https://s/p2.jpg');
    const { failed } = await refreshAgentWorkOrders({
      store,
      tenants: [TENANT_A],
      fetchList: async () => cards,
      fetchDetail: async (_tenant, id) => details[id]!,
      listOutbox: async () => [],
      removeSent: async () => undefined,
      refreshMe: async () => undefined,
      syncPhotos: (detail) => photos.sync(detail),
    });
    expect(failed).toBe(false);
    expect(files.downloads).toEqual(['https://s/p1.jpg']);

    const ready = await store.offlineReadyIds();
    expect(ready).toEqual(new Set([wo(1), wo(3)]));
    const list = toAgentList({
      cards: await store.list(),
      queue: [],
      seen: new Set(),
      here: null,
      now: new Date('2026-10-24T12:00:00.000Z'),
      ready,
    });
    expect(Object.fromEntries(list.items.map((item) => [item.id, item.offlineNote]))).toEqual({
      [wo(1)]: null,
      [wo(2)]: 'Ainda não disponível sem internet',
      [wo(3)]: null,
    });
  });

  it('falha ao guardar as fotos não derruba a atualização', async () => {
    const { store } = await setup();
    const { failed } = await refreshAgentWorkOrders({
      store,
      tenants: [TENANT_A],
      fetchList: async () => [makeCard({ id: wo(1) })],
      fetchDetail: async () => detailWith(1, [photo('p1')]),
      listOutbox: async () => [],
      removeSent: async () => undefined,
      refreshMe: async () => undefined,
      syncPhotos: async () => {
        throw new Error('disco cheio');
      },
    });
    expect(failed).toBe(false);
    expect(await store.detail(wo(1))).not.toBeNull();
    expect(await store.offlineReadyIds()).toEqual(new Set());
  });

  it('pronta sem internet: só as 3 primeiras fotos contam; sem id ou detalhe estragado, não (P4)', async () => {
    const { db, photos, store } = await setup();
    const four = detailWith(1, [photo('a'), photo('b'), photo('c'), photo('d')]);
    const noId = detailWith(2, [photo(undefined, 'https://s/x.jpg')]);
    for (const detail of [four, noId]) {
      await store.saveDetail(detail);
      await photos.sync(detail);
    }
    await store.saveDetail(detailWith(3, []));
    await store.saveDetail(detailWith(4, []));
    await db.runAsync('UPDATE agent_work_orders SET detail_json = ? WHERE id = ?', ['{', wo(4)]);

    expect(await store.offlineReadyIds()).toEqual(new Set([wo(1), wo(3)]));
  });
});
