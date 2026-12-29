import { beforeEach, describe, expect, it } from 'vitest';
import {
  NetworkError,
  PhotoMissingError,
  UploadRejectedError,
  backoffMs,
  MAX_SERVER_ATTEMPTS,
  MAX_UNEXPECTED_ATTEMPTS,
  clearBackoff,
  enqueueCreateRequest,
  isServerFailure,
  nextSendAt,
  outboxPhotoPath,
  outboxPhotoSegments,
  uploadTimeoutMs,
  enqueueWorkOrderAction,
  processOutbox,
  processOutboxItem,
  retryItem,
} from './outbox';
import { mapActionResponse, mapCreateRequestResponse } from './http-mapping';
import {
  FakeTransport,
  MemoryOutboxStore,
  TENANT_ID,
  actionOf,
  fakeConnection,
  makeItem,
  makeRequestItem,
  requestPayload,
} from './test-helpers';

let store: MemoryOutboxStore;
let transport: FakeTransport;
let clock: { now: number; advance(ms: number): void };
let calls: { uploadDurationMs: number | null; sentOffline: boolean }[];

const DEVICE = { platform: 'android' as const, appVersion: '1.0.0', model: 'SM-S908E' };

const deps = () => ({
  store,
  transport,
  connection: fakeConnection(calls),
  device: () => DEVICE,
  now: () => clock.now,
});

beforeEach(() => {
  store = new MemoryOutboxStore();
  transport = new FakeTransport();
  calls = [];
  clock = {
    now: 1_000_000,
    advance(ms) {
      this.now += ms;
    },
  };
});

describe('backoffMs', () => {
  it('doubles up to the cap', () => {
    expect(backoffMs(1)).toBe(5_000);
    expect(backoffMs(2)).toBe(10_000);
    expect(backoffMs(10)).toBe(300_000);
  });
});

describe('processOutbox', () => {
  it('sends due items in creation order', async () => {
    await store.add(
      makeItem({
        id: 'c',
        createdAt: 3,
        action: 'start',
        photoPaths: [],
        photoKeys: [],
        note: null,
      }),
    );
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(makeItem({ id: 'b', createdAt: 2, photoPaths: [], photoKeys: [] }));
    const result = await processOutbox(deps());
    expect(result).toEqual({
      sent: 3,
      conflicts: 0,
      failed: 0,
      stoppedByNetwork: false,
      created: [],
    });
    expect(transport.sent.map((s) => s.input.clientActionId)).toEqual(['a', 'b', 'c']);
    expect((await store.get('a')).status).toBe('done');
  });

  it('builds the action input with keys, note and connection', async () => {
    const item = makeItem({ createdOffline: true });
    await store.add(item);
    await processOutbox(deps());
    expect(transport.sent[0]).toMatchObject({
      tenantId: TENANT_ID,
      workOrderId: actionOf(item).workOrderId,
      input: {
        clientActionId: item.id,
        action: 'complete',
        occurredAt: actionOf(item).occurredAt,
        note: 'Serviço feito',
        location: null,
        photoKeys: ['k1'],
        sentAt: new Date(clock.now).toISOString(),
      },
    });
    expect(transport.uploadTenants).toEqual([TENANT_ID]);
  });

  it('sentAt é a hora do aparelho em cada tentativa, não a de enfileirar (#22)', async () => {
    await store.add(makeItem({ photoPaths: [], photoKeys: [] }));
    transport.failNextSendWith(new NetworkError());
    await processOutbox(deps());
    clock.advance(backoffMs(1) + 60_000);
    await processOutbox(deps());
    expect(transport.sent).toHaveLength(1);
    const [sent] = transport.sent;
    expect(sent?.input.sentAt).toBe(new Date(clock.now).toISOString());
    // A hora da ação não muda: só a do envio.
    expect(sent?.input.occurredAt).toBe('2026-10-22T10:00:00.000Z');
  });

  it('sends the impediment reason and the device location', async () => {
    const location = { lat: -23.55, lng: -46.63, accuracyM: 8 };
    await store.add(
      makeItem({
        action: 'report_impediment',
        note: 'Falta o asfalto',
        impedimentReason: 'missing_material',
        location,
      }),
    );
    await processOutbox(deps());
    expect(transport.sent[0]?.input).toMatchObject({
      action: 'report_impediment',
      note: 'Falta o asfalto',
      impedimentReason: 'missing_material',
      location,
    });
  });

  it('403 not_a_member rejects the item instead of retrying', async () => {
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(makeItem({ id: 'b', createdAt: 2, photoPaths: [], photoKeys: [] }));
    transport.resultNext(mapActionResponse(403, JSON.stringify({ code: 'not_a_member' })));
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ failed: 1, sent: 1, stoppedByNetwork: false });
    expect(await store.get('a')).toMatchObject({
      status: 'rejected',
      rejection: { code: 'not_a_member' },
      attempts: 0,
    });
  });

  it('404 work_order_not_found rejects the item', async () => {
    await store.add(makeItem({ photoPaths: [], photoKeys: [] }));
    transport.resultNext(mapActionResponse(404, JSON.stringify({ code: 'work_order_not_found' })));
    await processOutbox(deps());
    expect(await store.get(makeItem().id)).toMatchObject({
      status: 'rejected',
      rejection: { code: 'work_order_not_found' },
    });
  });

  it('a photo already used rejects the item', async () => {
    await store.add(makeItem({ photoPaths: [], photoKeys: [] }));
    transport.resultNext(mapActionResponse(409, JSON.stringify({ code: 'photo_already_used' })));
    await processOutbox(deps());
    expect(await store.get(makeItem().id)).toMatchObject({
      status: 'rejected',
      rejection: { code: 'photo_already_used' },
    });
  });

  it('an upload refused for membership rejects the item', async () => {
    const item = makeItem();
    await store.add(item);
    transport.failUploadWith(item.photoPaths[0]!, new UploadRejectedError('not_a_member'));
    await processOutbox(deps());
    expect(await store.get(item.id)).toMatchObject({
      status: 'rejected',
      rejection: { code: 'not_a_member' },
    });
  });

  it('an action without a tenant is rejected without calling the API', async () => {
    const item = makeItem();
    const { tenantId: _tenantId, ...legacy } = actionOf(item);
    await store.add({ ...item, payload: legacy });
    await processOutbox(deps());
    expect(transport.uploads).toEqual([]);
    expect(transport.sent).toEqual([]);
    expect(await store.get(item.id)).toMatchObject({
      status: 'rejected',
      rejection: { code: 'missing_tenant' },
    });
  });

  it('resumes without re-uploading photos', async () => {
    const item = makeItem();
    await store.add(item);
    transport.failNextSendWith(new NetworkError('timeout'));
    await processOutbox(deps());
    expect(await store.get(item.id)).toMatchObject({
      status: 'pending',
      photoKeys: ['k1'],
      attempts: 1,
    });
    clock.advance(backoffMs(1));
    await processOutbox(deps());
    expect(transport.uploads).toEqual([item.photoPaths[0]]);
    expect((await store.get(item.id)).status).toBe('done');
  });

  it('marks conflicts and keeps going', async () => {
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(makeItem({ id: 'b', createdAt: 2, photoPaths: [], photoKeys: [] }));
    transport.resultNext({ kind: 'conflict', status: 'cancelled' });
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ conflicts: 1, sent: 1 });
    expect(await store.get('a')).toMatchObject({ status: 'conflict', fieldReportId: null });
    expect((await store.get('b')).status).toBe('done');
  });

  it('conflito com registro de campo guarda o id no item (#22)', async () => {
    await store.add(makeItem({ photoPaths: [], photoKeys: [] }));
    transport.resultNext({ kind: 'conflict', status: 'completed', fieldReportId: 'fr-1' });
    await processOutbox(deps());
    expect(await store.get(makeItem().id)).toMatchObject({
      status: 'conflict',
      lastError: 'completed',
      fieldReportId: 'fr-1',
      retryable: false,
    });
  });

  it('marks rejected items as failed with the code and keeps going', async () => {
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(
      makeItem({
        id: 'b',
        workOrderId: '77777777-7777-4777-8777-777777777777',
        createdAt: 2,
        photoPaths: [],
        photoKeys: [],
      }),
    );
    transport.resultNext({ kind: 'rejected', code: 'not_allowed' });
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ failed: 1, sent: 1 });
    expect(await store.get('a')).toMatchObject({
      status: 'failed',
      lastError: 'not_allowed',
      retryable: false,
    });
  });

  it('stops at the first network error', async () => {
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(makeItem({ id: 'b', createdAt: 2, photoPaths: [], photoKeys: [] }));
    transport.failNextSendWith(new NetworkError('offline'));
    const result = await processOutbox(deps());
    expect(result).toEqual({
      sent: 0,
      conflicts: 0,
      failed: 0,
      stoppedByNetwork: true,
      created: [],
    });
    expect(transport.sent).toEqual([]);
    expect((await store.get('b')).attempts).toBe(0);
  });

  it('stops on a network error during upload', async () => {
    const item = makeItem();
    await store.add(item);
    transport.failUploadWith(item.photoPaths[0]!, new NetworkError('timeout'));
    const result = await processOutbox(deps());
    expect(result.stoppedByNetwork).toBe(true);
    expect(await store.get(item.id)).toMatchObject({ status: 'pending', attempts: 1 });
  });

  it('backs off after a network error', async () => {
    const item = makeItem({ photoPaths: [], photoKeys: [] });
    await store.add(item);
    transport.failNextSendWith(new NetworkError('offline'));
    await processOutbox(deps());
    expect((await processOutbox(deps())).sent).toBe(0);
    expect((await store.get(item.id)).nextAttemptAt).toBe(clock.now + backoffMs(1));
    expect(backoffMs(1)).toBe(5_000);
    expect(backoffMs(10)).toBe(300_000);
  });

  it('resets items left in flight', async () => {
    const item = makeItem({ photoPaths: [], photoKeys: [] });
    await store.add(item);
    await store.update(item.id, { status: 'sending' });
    expect((await processOutbox(deps())).sent).toBe(1);
  });

  it('fails an item whose photo file is gone', async () => {
    const item = makeItem();
    await store.add(item);
    transport.failUploadWith(item.photoPaths[0]!, new PhotoMissingError('sumiu'));
    const result = await processOutbox(deps());
    expect(result.failed).toBe(1);
    expect(await store.get(item.id)).toMatchObject({
      status: 'failed',
      lastError: 'photo_missing',
    });
  });

  it('fails an item whose upload was rejected and still sends the next', async () => {
    const first = makeItem({ id: 'a', photoPaths: ['/a.jpg'], photoKeys: [null] });
    const second = makeItem({
      id: 'b',
      workOrderId: '77777777-7777-4777-8777-777777777777',
      photoPaths: [],
      photoKeys: [],
    });
    await store.add(first);
    await store.add(second);
    transport.failUploadWith('/a.jpg', new UploadRejectedError('uploads_400'));
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ failed: 1, sent: 1 });
    expect(await store.get('a')).toMatchObject({ status: 'failed', lastError: 'uploads_400' });
    expect(await store.get('b')).toMatchObject({ status: 'done' });
  });

  it('flags actions created offline', async () => {
    await store.add(makeItem({ createdOffline: true, photoPaths: [], photoKeys: [] }));
    await processOutbox(deps());
    expect(calls).toEqual([{ uploadDurationMs: null, sentOffline: true }]);
  });

  it('sums the upload durations of this run', async () => {
    await store.add(makeItem({ photoPaths: ['/a.jpg', '/b.jpg'], photoKeys: [null, null] }));
    await processOutbox(deps());
    expect(calls).toEqual([{ uploadDurationMs: 200, sentOffline: false }]);
  });
});

describe('retryItem (#22)', () => {
  it('foto inválida: fica recuperável e a nova tentativa sobe só aquela foto de novo', async () => {
    const item = makeItem({ photoPaths: ['/a.jpg', '/b.jpg'], photoKeys: [null, null] });
    await store.add(item);
    transport.resultNext({ kind: 'rejected', code: 'photo_invalid', key: 'k2' });
    await processOutbox(deps());
    expect(await store.get(item.id)).toMatchObject({
      status: 'failed',
      lastError: 'photo_invalid',
      retryable: true,
      photoKeys: ['k1', null],
    });

    clock.advance(1_000);
    expect(await retryItem(store, item.id, () => clock.now)).toBe(true);
    expect(await store.get(item.id)).toMatchObject({
      status: 'pending',
      attempts: 0,
      nextAttemptAt: clock.now,
      lastError: null,
      retryable: false,
    });
    await processOutbox(deps());
    expect(transport.uploads).toEqual(['/a.jpg', '/b.jpg', '/b.jpg']);
    expect(transport.sent.at(-1)?.input.photoKeys).toEqual(['k1', 'k3']);
    expect((await store.get(item.id)).status).toBe('done');
  });

  it('foto inválida sem a chave na resposta: sobem todas de novo', async () => {
    const item = makeItem({ photoPaths: ['/a.jpg', '/b.jpg'], photoKeys: [null, null] });
    await store.add(item);
    transport.resultNext({ kind: 'rejected', code: 'photo_invalid' });
    await processOutbox(deps());
    expect((await store.get(item.id)).photoKeys).toEqual([null, null]);
  });

  it('foto inválida com uma chave que o item não tem: sobem todas de novo', async () => {
    const item = makeItem({ photoPaths: ['/a.jpg', '/b.jpg'], photoKeys: [null, null] });
    await store.add(item);
    transport.resultNext({ kind: 'rejected', code: 'photo_invalid', key: 'outra' });
    await processOutbox(deps());
    expect((await store.get(item.id)).photoKeys).toEqual([null, null]);
  });

  it('erro inesperado com as tentativas esgotadas fica recuperável', async () => {
    await store.add(
      makeItem({ photoPaths: [], photoKeys: [], attempts: MAX_UNEXPECTED_ATTEMPTS - 1 }),
    );
    transport.failNextSendWith(new SyntaxError('html'));
    await processOutbox(deps());
    const id = makeItem().id;
    expect(await store.get(id)).toMatchObject({ status: 'failed', retryable: true });
    expect(await retryItem(store, id, () => clock.now)).toBe(true);
    await processOutbox(deps());
    expect((await store.get(id)).status).toBe('done');
  });

  it('recusas definitivas, foto que sumiu e conflito não voltam para a fila', async () => {
    const missing = makeItem({ id: 'missing' });
    await store.add(missing);
    transport.failUploadWith(missing.photoPaths[0]!, new PhotoMissingError('sumiu'));
    await processOutbox(deps());
    expect(await store.get('missing')).toMatchObject({ status: 'failed', retryable: false });

    await store.add(makeItem({ id: 'rejected', status: 'rejected', lastError: 'not_a_member' }));
    await store.add(makeItem({ id: 'conflict', status: 'conflict', lastError: 'completed' }));
    await store.add(makeItem({ id: 'pending' }));
    for (const id of ['missing', 'rejected', 'conflict', 'pending', 'nope']) {
      expect(await retryItem(store, id, () => clock.now)).toBe(false);
    }
    expect((await store.get('missing')).status).toBe('failed');
    expect((await store.get('rejected')).status).toBe('rejected');
  });
});

describe('enqueueWorkOrderAction', () => {
  const enqueueDeps = {
    randomUuid: () => 'uuid-1',
    stashPhoto: async (id: string, _uri: string, i: number) => `/outbox/${id}/${i}.jpg`,
    now: () => 42,
  };

  it('stores a pending item with stashed photos', async () => {
    const item = await enqueueWorkOrderAction(
      store,
      {
        tenantId: TENANT_ID,
        workOrderId: 'wo',
        action: 'complete',
        note: 'ok ok',
        photoUris: ['file:///tmp/x.jpg'],
        online: false,
        userId: 'user-1',
      },
      enqueueDeps,
    );
    expect(item).toMatchObject({
      id: 'uuid-1',
      kind: 'work_order_action',
      userId: 'user-1',
      status: 'pending',
      createdOffline: true,
      payload: {
        tenantId: TENANT_ID,
        workOrderId: 'wo',
        action: 'complete',
        note: 'ok ok',
        impedimentReason: null,
        location: null,
      },
      photoPaths: ['/outbox/uuid-1/0.jpg'],
      photoKeys: [null],
      attempts: 0,
      createdAt: 42,
    });
    expect(await store.get('uuid-1')).toEqual(item);
  });

  it('keeps the category and address for the notice, without sending them', async () => {
    const item = await enqueueWorkOrderAction(
      store,
      {
        tenantId: TENANT_ID,
        workOrderId: 'wo',
        action: 'start',
        display: { categoryName: 'Buraco na via', address: 'Rua das Flores, 120' },
        online: true,
        userId: 'user-1',
      },
      enqueueDeps,
    );
    expect(item.payload).toMatchObject({
      display: { categoryName: 'Buraco na via', address: 'Rua das Flores, 120' },
    });
    const sender = new FakeTransport();
    await processOutbox({ ...deps(), transport: sender });
    expect(sender.sent[0]?.input).not.toHaveProperty('display');
  });

  it('enqueue rejects a second impediment photo', async () => {
    const stashed: string[] = [];
    const input = {
      tenantId: TENANT_ID,
      workOrderId: 'wo',
      action: 'report_impediment' as const,
      note: 'Falta o asfalto',
      impedimentReason: 'missing_material' as const,
      photoUris: ['file:///a.jpg', 'file:///b.jpg'],
      online: true,
      userId: 'user-1',
    };
    await expect(
      enqueueWorkOrderAction(store, input, {
        ...enqueueDeps,
        stashPhoto: async (id, uri) => {
          stashed.push(uri);
          return `/outbox/${id}/x.jpg`;
        },
      }),
    ).rejects.toThrow('too_many_photos');
    expect(stashed).toEqual([]);
    expect(await store.list()).toEqual([]);
    // Uma foto passa; iniciar não leva nenhuma.
    await enqueueWorkOrderAction(store, { ...input, photoUris: ['file:///a.jpg'] }, enqueueDeps);
    await expect(
      enqueueWorkOrderAction(
        store,
        { ...input, action: 'start', photoUris: ['file:///a.jpg'] },
        enqueueDeps,
      ),
    ).rejects.toThrow('too_many_photos');
  });

  it('enqueue uses one clock for occurredAt and createdAt', async () => {
    let tick = 1_000;
    const item = await enqueueWorkOrderAction(
      store,
      {
        tenantId: TENANT_ID,
        workOrderId: 'wo',
        action: 'start',
        online: true,
        userId: 'user-1',
        location: { lat: -23.5, lng: -46.6, accuracyM: null },
      },
      { ...enqueueDeps, now: () => (tick += 1_000) },
    );
    expect(item.createdAt).toBe(2_000);
    expect(actionOf(item).occurredAt).toBe(new Date(2_000).toISOString());
    expect(actionOf(item).location).toEqual({ lat: -23.5, lng: -46.6, accuracyM: null });
  });
});

describe('strict FIFO and unexpected errors', () => {
  it('does not let a newer item overtake one that is backing off', async () => {
    const mk = (id: string, createdAt: number) =>
      makeItem({ id, createdAt, photoPaths: [], photoKeys: [] });
    await store.add(mk('a', 1));
    await store.add(mk('b', 2));
    transport.failNextSendWith(new NetworkError('offline'));
    await processOutbox(deps());
    const second = await processOutbox(deps());
    expect(second.sent).toBe(0);
    expect(transport.sent).toEqual([]);
    clock.advance(backoffMs(1));
    await processOutbox(deps());
    expect(transport.sent.map((s) => s.input.clientActionId)).toEqual(['a', 'b']);
  });

  it('retries unexpected errors with backoff and then fails the item', async () => {
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(
      makeItem({
        id: 'b',
        workOrderId: '77777777-7777-4777-8777-777777777777',
        createdAt: 2,
        photoPaths: [],
        photoKeys: [],
      }),
    );
    for (let i = 1; i < MAX_UNEXPECTED_ATTEMPTS; i++) {
      transport.failNextSendWith(new SyntaxError('html'));
      await processOutbox(deps());
      expect(await store.get('a')).toMatchObject({ status: 'pending', attempts: i });
      expect((await store.get('a')).nextAttemptAt).toBe(clock.now + backoffMs(i));
      expect(transport.sent).toEqual([]);
      clock.advance(backoffMs(i));
    }
    transport.failNextSendWith(new SyntaxError('html'));
    const result = await processOutbox(deps());
    expect(await store.get('a')).toMatchObject({ status: 'failed' });
    expect((await store.get('a')).lastError).toMatch(/^unexpected_error/);
    expect(result).toMatchObject({ failed: 1, sent: 1 });
    expect((await store.get('b')).status).toBe('done');
  });
});

describe('create_request', () => {
  it('create_request uploads photos then sends the request', async () => {
    const item = makeRequestItem({ createdOffline: true });
    await store.add(item);
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ sent: 1, failed: 0 });
    expect(transport.uploads).toEqual(item.photoPaths);
    expect(transport.uploadKinds).toEqual(['create_request', 'create_request']);
    expect(transport.created).toHaveLength(1);
    const sent = transport.created[0]!;
    expect(sent).toMatchObject({
      clientActionId: item.id,
      categoryId: '55555555-5555-4555-8555-555555555555',
      photoKeys: ['k1', 'k2'],
      connection: { sentOffline: true, uploadDurationMs: 200 },
    });
    // O que só serve para a tela da fila não vai para a API.
    expect(sent).not.toHaveProperty('display');
    expect(await store.get(item.id)).toMatchObject({ status: 'done', lastError: null });
  });

  it('create request sends the device of the phone, also for an item queued before', async () => {
    // O payload guardado na fila nunca tem device (item antigo ou novo): ele é lido no envio.
    const item = makeRequestItem();
    expect(item.payload).not.toHaveProperty('device');
    await store.add(item);
    await processOutbox(deps());
    expect(transport.created[0]).toMatchObject({ device: DEVICE });
  });

  it('enqueueCreateRequest stores a pending item that the queue sends', async () => {
    const item = await enqueueCreateRequest(
      store,
      {
        userId: 'user-1',
        payload: requestPayload({ clientActionId: 'uuid-1' }),
        photoUris: ['file:///a.jpg'],
        online: false,
      },
      {
        randomUuid: () => 'uuid-1',
        stashPhoto: async (id, _uri, i) => `/outbox/${id}/${i}.jpg`,
        now: () => 7,
      },
    );
    expect(item).toMatchObject({
      id: 'uuid-1',
      kind: 'create_request',
      userId: 'user-1',
      status: 'pending',
      rejection: null,
      createdOffline: true,
      photoPaths: ['/outbox/uuid-1/0.jpg'],
      photoKeys: [null],
      createdAt: 7,
    });
    await processOutbox(deps());
    expect(transport.created[0]?.clientActionId).toBe('uuid-1');
  });

  it('rejected request stays in the queue with its reason', async () => {
    await store.add(makeRequestItem({ id: 'a', createdAt: 1 }));
    await store.add(makeRequestItem({ id: 'b', createdAt: 2 }));
    await store.add(makeRequestItem({ id: 'c', createdAt: 3 }));
    const municipality = { ibgeCode: '3509502', name: 'Campinas', state: 'SP' };
    transport.createResultNext({ kind: 'rejected', code: 'municipality_not_served', municipality });
    transport.createResultNext({ kind: 'rejected', code: 'category_unavailable' });
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ sent: 1, failed: 2, stoppedByNetwork: false });
    expect(await store.get('a')).toMatchObject({
      status: 'rejected',
      rejection: { code: 'municipality_not_served', municipality },
    });
    expect(await store.get('b')).toMatchObject({
      status: 'rejected',
      rejection: { code: 'category_unavailable' },
    });
    // Recusada não volta para a fila: a próxima passada não reenvia.
    await processOutbox(deps());
    expect(transport.created.map((c) => c.clientActionId)).toEqual(['a', 'b', 'c']);
    expect((await store.list()).map((i) => i.id)).toEqual(['a', 'b', 'c']);
  });

  it('o item da fila leva as respostas às perguntas no envio', async () => {
    const answers = [{ questionId: '88888888-8888-4888-8888-888888888888', answer: true }];
    await store.add(makeRequestItem({ id: 'a' }, { answers }));
    await processOutbox(deps());
    expect(transport.created[0]?.answers).toEqual(answers);
  });

  it('respostas recusadas (perguntas mudaram) reenviam uma vez sem as respostas', async () => {
    const answers = [{ questionId: '88888888-8888-4888-8888-888888888888', answer: true }];
    await store.add(makeRequestItem({ id: 'a' }, { answers }));
    transport.createResultNext({ kind: 'rejected', code: 'invalid_answers' });
    const result = await processOutbox(deps());
    expect(result).toMatchObject({ sent: 1, failed: 0 });
    expect(transport.created.map((c) => c.answers)).toEqual([answers, undefined]);
    expect((await store.get('a'))?.status).toBe('done');
    // O item guardado também perde as respostas: uma nova tentativa não as manda de novo.
    expect((await store.get('a'))?.payload).not.toHaveProperty('answers');
  });

  it('no envio imediato pela tela, a recusa invalid_answers volta para a tela, sem reenvio', async () => {
    const answers = [{ questionId: '88888888-8888-4888-8888-888888888888', answer: true }];
    await store.add(makeRequestItem({ id: 'a' }, { answers }));
    transport.createResultNext({ kind: 'rejected', code: 'invalid_answers' });
    const outcome = await processOutboxItem(
      { ...deps(), interactive: true },
      (await store.get('a'))!,
    );
    expect(outcome).toMatchObject({ kind: 'rejected', rejection: { code: 'invalid_answers' } });
    expect(transport.created).toHaveLength(1);
    // As respostas continuam no item: a tela decide o que fazer.
    expect((await store.get('a'))?.payload).toHaveProperty('answers', answers);
  });

  it('sem respostas para tirar, a recusa invalid_answers fica na fila como recusa', async () => {
    await store.add(makeRequestItem({ id: 'a' }));
    transport.createResultNext({ kind: 'rejected', code: 'invalid_answers' });
    await processOutbox(deps());
    expect(await store.get('a')).toMatchObject({
      status: 'rejected',
      rejection: { code: 'invalid_answers' },
    });
    expect(transport.created).toHaveLength(1);
  });

  it('other refusals fail the item with the code', async () => {
    await store.add(makeRequestItem({ id: 'a' }));
    transport.createResultNext({ kind: 'rejected', code: 'photo_already_used' });
    await processOutbox(deps());
    expect(await store.get('a')).toMatchObject({
      status: 'failed',
      rejection: null,
      lastError: 'photo_already_used',
    });
  });

  it('occurrence_unavailable falls back to a new occurrence', async () => {
    const occurrenceId = '66666666-6666-4666-8666-666666666666';
    await store.add(makeRequestItem({ id: 'a' }, { occurrenceId }));
    transport.createResultNext({ kind: 'occurrence_unavailable' });
    const outcome = await processOutboxItem(deps(), await store.get('a'));
    expect(outcome).toMatchObject({ kind: 'sent', result: { protocol: '2026-000200' } });
    expect(transport.created).toHaveLength(2);
    expect(transport.created[0]?.occurrenceId).toBe(occurrenceId);
    expect(transport.created[1]).not.toHaveProperty('occurrenceId');
    expect(transport.created[1]?.clientActionId).toBe(transport.created[0]?.clientActionId);
    // As fotos já enviadas não sobem de novo.
    expect(transport.uploads).toHaveLength(2);
    const stored = await store.get('a');
    expect(stored.status).toBe('done');
    expect(stored.payload).not.toHaveProperty('occurrenceId');
  });

  it('408 and 429 retry later', async () => {
    for (const status of [408, 429]) {
      store = new MemoryOutboxStore();
      transport = new FakeTransport();
      await store.add(makeRequestItem({ id: 'a' }));
      transport.createResultNext(
        (() => {
          try {
            mapCreateRequestResponse(status, JSON.stringify({ code: 'slow_down' }));
          } catch (error) {
            return error as Error;
          }
          throw new Error(`${status} deveria virar nova tentativa`);
        })(),
      );
      const result = await processOutbox(deps());
      expect(result.stoppedByNetwork).toBe(true);
      expect(await store.get('a')).toMatchObject({
        status: 'pending',
        attempts: 1,
        nextAttemptAt: clock.now + backoffMs(1),
        lastError: `http_${status}`,
      });
      clock.advance(backoffMs(1));
      await processOutbox(deps());
      expect((await store.get('a')).status).toBe('done');
    }
  });

  it('a network error mid-way keeps the request queued', async () => {
    await store.add(makeRequestItem({ id: 'a' }));
    transport.failUploadWith('/outbox/r/1.jpg', new NetworkError('timeout'));
    const outcome = await processOutboxItem(deps(), await store.get('a'));
    expect(outcome).toEqual({ kind: 'retry', error: 'timeout' });
    expect(await store.get('a')).toMatchObject({ status: 'pending', photoKeys: ['k1', null] });
  });
});

describe('pass results and owner', () => {
  it('reports the requests it created with their server ids', async () => {
    await store.add(makeRequestItem({ id: 'r-1', photoPaths: [], photoKeys: [] }));
    await store.add(makeItem({ id: 'a-1', createdAt: 2, photoPaths: [], photoKeys: [] }));
    const result = await processOutbox(deps());
    expect(result.sent).toBe(2);
    expect(result.created).toEqual([
      { itemId: 'r-1', requestId: '33333333-3333-4333-8333-333333333333' },
    ]);
  });

  it('skips items of another user when the owner is known', async () => {
    await store.add(
      makeItem({ id: 'mine', userId: 'user-1', createdAt: 1, photoPaths: [], photoKeys: [] }),
    );
    await store.add(
      makeItem({ id: 'other', userId: 'user-2', createdAt: 2, photoPaths: [], photoKeys: [] }),
    );
    await store.add(
      makeItem({ id: 'unknown', userId: '', createdAt: 3, photoPaths: [], photoKeys: [] }),
    );
    const result = await processOutbox({ ...deps(), ownerId: 'user-1' });
    expect(transport.sent.map((s) => s.input.clientActionId)).toEqual(['mine', 'unknown']);
    expect(result.sent).toBe(2);
    expect((await store.get('other')).status).toBe('pending');
  });

  it('sends every item when the owner is not known', async () => {
    await store.add(
      makeItem({ id: 'a', userId: 'user-1', createdAt: 1, photoPaths: [], photoKeys: [] }),
    );
    await store.add(
      makeItem({ id: 'b', userId: 'user-2', createdAt: 2, photoPaths: [], photoKeys: [] }),
    );
    await processOutbox({ ...deps(), ownerId: null });
    expect(transport.sent.map((s) => s.input.clientActionId)).toEqual(['a', 'b']);
  });
});

const OTHER_WO = '77777777-7777-4777-8777-777777777777';

describe('erro do servidor (audit F2)', () => {
  it('separa erro do servidor de falta de sinal', () => {
    expect(isServerFailure('http_500')).toBe(true);
    expect(isServerFailure('uploads_503')).toBe(true);
    expect(isServerFailure('put_403')).toBe(true);
    expect(isServerFailure('put_500')).toBe(true);
    expect(isServerFailure('http_429')).toBe(false);
    expect(isServerFailure('http_408')).toBe(false);
    expect(isServerFailure('http_302')).toBe(false);
    expect(isServerFailure('uploads_400')).toBe(false);
    expect(isServerFailure('Aborted')).toBe(false);
    expect(isServerFailure('unauthorized')).toBe(false);
    expect(isServerFailure('invalid_action_response')).toBe(false);
  });

  it('depois do limite, o item vira falha recuperável e a fila segue', async () => {
    await store.add(makeItem({ id: 'a', createdAt: 1, photoPaths: [], photoKeys: [] }));
    await store.add(
      makeItem({ id: 'b', createdAt: 2, workOrderId: OTHER_WO, photoPaths: [], photoKeys: [] }),
    );
    for (let i = 1; i < MAX_SERVER_ATTEMPTS; i++) {
      transport.failNextSendWith(new NetworkError('http_500'));
      await processOutbox(deps());
      expect(await store.get('a')).toMatchObject({ status: 'pending', serverAttempts: i });
      expect(transport.sent).toEqual([]);
      clock.advance(backoffMs(i));
    }
    transport.failNextSendWith(new NetworkError('http_500'));
    const result = await processOutbox(deps());

    expect(await store.get('a')).toMatchObject({
      status: 'failed',
      retryable: true,
      lastError: 'http_500',
      serverAttempts: MAX_SERVER_ATTEMPTS,
    });
    expect(result).toMatchObject({ failed: 1, sent: 1 });
    expect((await store.get('b')).status).toBe('done');
  });

  it('falta de sinal não conta para o limite', async () => {
    await store.add(
      makeItem({ id: 'a', photoPaths: [], photoKeys: [], serverAttempts: MAX_SERVER_ATTEMPTS - 1 }),
    );
    transport.failNextSendWith(new NetworkError('Network request failed'));
    await processOutbox(deps());
    expect(await store.get('a')).toMatchObject({
      status: 'pending',
      serverAttempts: MAX_SERVER_ATTEMPTS - 1,
      attempts: 1,
    });
  });

  it('"Tentar de novo" zera as tentativas com erro do servidor', async () => {
    await store.add(
      makeItem({ id: 'a', status: 'failed', retryable: true, serverAttempts: MAX_SERVER_ATTEMPTS }),
    );
    expect(await retryItem(store, 'a', () => clock.now)).toBe(true);
    expect(await store.get('a')).toMatchObject({ status: 'pending', serverAttempts: 0 });
  });
});

describe('ação que depende de outra da mesma atividade (audit F7)', () => {
  it('o Concluir espera enquanto o Iniciar da mesma atividade está com falha', async () => {
    await store.add(
      makeItem({ id: 'start', action: 'start', createdAt: 1, status: 'failed', retryable: true }),
    );
    await store.add(makeItem({ id: 'done', createdAt: 2, photoPaths: [], photoKeys: [] }));
    await store.add(
      makeItem({ id: 'other', createdAt: 3, workOrderId: OTHER_WO, photoPaths: [], photoKeys: [] }),
    );

    const result = await processOutbox(deps());

    expect(result).toMatchObject({ sent: 1 });
    expect(transport.sent.map((s) => s.workOrderId)).toEqual([OTHER_WO]);
    expect((await store.get('done')).status).toBe('pending');
  });

  it('quando o Iniciar falha na própria passada, o Concluir não sai atrás dele', async () => {
    await store.add(
      makeItem({ id: 'start', action: 'start', createdAt: 1, photoPaths: [], photoKeys: [] }),
    );
    await store.add(makeItem({ id: 'done', createdAt: 2, photoPaths: [], photoKeys: [] }));
    transport.resultNext({ kind: 'rejected', code: 'not_allowed' });

    await processOutbox(deps());

    // Só o Iniciar foi enviado (e recusado).
    expect(transport.sent.map((sent) => sent.input.action)).toEqual(['start']);
    expect((await store.get('done')).status).toBe('pending');
  });

  it('removido o Iniciar com falha, o Concluir sai', async () => {
    await store.add(makeItem({ id: 'start', action: 'start', createdAt: 1, status: 'failed' }));
    await store.add(makeItem({ id: 'done', createdAt: 2, photoPaths: [], photoKeys: [] }));
    await store.remove('start');

    await processOutbox(deps());

    expect((await store.get('done')).status).toBe('done');
  });
});

describe('quando a fila tem o que enviar (audit F3 e F11)', () => {
  it('vale a espera do primeiro item que pode sair, não a menor de todas', async () => {
    const items = [
      makeItem({ id: 'a', createdAt: 1, nextAttemptAt: 5_000 }),
      makeItem({ id: 'b', createdAt: 2, workOrderId: OTHER_WO, nextAttemptAt: 0 }),
    ];
    expect(nextSendAt(items, 'user-1')).toBe(5_000);
  });

  it('ignora itens de outro dono e os que esperam uma ação com falha', async () => {
    const items = [
      makeItem({ id: 'x', createdAt: 1, userId: 'outra', nextAttemptAt: 0 }),
      makeItem({ id: 'f', createdAt: 2, action: 'start', status: 'failed' }),
      makeItem({ id: 'held', createdAt: 3, nextAttemptAt: 0 }),
      makeItem({ id: 'ok', createdAt: 4, workOrderId: OTHER_WO, nextAttemptAt: 9_000 }),
    ];
    expect(nextSendAt(items, 'user-1')).toBe(9_000);
    expect(nextSendAt(items.slice(0, 3), 'user-1')).toBeNull();
  });

  it('a volta da rede tira a espera dos pendentes, sem zerar as tentativas', async () => {
    await store.add(makeItem({ id: 'a', attempts: 6, nextAttemptAt: clock.now + 300_000 }));
    await store.add(makeItem({ id: 'b', status: 'failed', nextAttemptAt: clock.now + 300_000 }));

    await clearBackoff(store);

    expect(await store.get('a')).toMatchObject({ nextAttemptAt: 0, attempts: 6 });
    expect((await store.get('b')).nextAttemptAt).toBe(clock.now + 300_000);
  });
});

describe('caminho das fotos da fila (audit F1)', () => {
  it('grava o caminho relativo à pasta de documentos', () => {
    expect(outboxPhotoPath('abc', 2)).toBe('outbox/abc/2.jpg');
    expect(outboxPhotoSegments('outbox/abc/2.jpg')).toEqual(['outbox', 'abc', '2.jpg']);
  });

  it('refaz o caminho absoluto antigo a partir de outbox/ (pasta do app mudou no iOS)', () => {
    const old =
      'file:///var/mobile/Containers/Data/Application/1111-AAAA/Documents/outbox/abc/0.jpg';
    expect(outboxPhotoSegments(old)).toEqual(['outbox', 'abc', '0.jpg']);
    expect(outboxPhotoSegments('file:///data/user/0/br.alocidadao/files/outbox/abc/1.jpg')).toEqual(
      ['outbox', 'abc', '1.jpg'],
    );
  });

  it('não aceita caminho fora da fila', () => {
    expect(outboxPhotoSegments('file:///cache/Camera/x.jpg')).toBeNull();
    expect(outboxPhotoSegments('outbox/../drafts/x.jpg')).toBeNull();
    expect(outboxPhotoSegments('outbox/abc/sub/0.jpg')).toBeNull();
  });
});

describe('tempo limite do envio da foto (audit F6)', () => {
  it('cresce com o tamanho, com teto de 5 min', () => {
    expect(uploadTimeoutMs(0)).toBe(30_000);
    expect(uploadTimeoutMs(300 * 1024)).toBe(30_000 + 75_000);
    expect(uploadTimeoutMs(1024 * 1024)).toBe(30_000 + 256_000);
    expect(uploadTimeoutMs(50 * 1024 * 1024)).toBe(300_000);
  });
});
