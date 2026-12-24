import { describe, expect, it, vi } from 'vitest';
import {
  applyBackgroundRegistration,
  createRegistrationQueue,
  runBackgroundSync,
  shouldRunInBackground,
} from './background-run';
import { processOutbox } from './outbox';
import { nodeDb } from './node-db';
import { SqliteOutboxStore, migrateOutbox } from './outbox-schema';
import { FakeTransport, fakeConnection, makeItem } from './test-helpers';

const quiet = () => vi.spyOn(console, 'warn').mockImplementation(() => undefined);

describe('runBackgroundSync (#22)', () => {
  it('sem sessão não faz nada', async () => {
    const sync = vi.fn(async () => undefined);
    const refreshAgent = vi.fn(async () => undefined);
    expect(await runBackgroundSync({ isSignedIn: async () => false, sync, refreshAgent })).toBe(
      'success',
    );
    expect(sync).not.toHaveBeenCalled();
    expect(refreshAgent).not.toHaveBeenCalled();
  });

  it('com sessão envia e depois atualiza as atividades', async () => {
    const order: string[] = [];
    const result = await runBackgroundSync({
      isSignedIn: async () => true,
      sync: async () => void order.push('sync'),
      refreshAgent: async () => void order.push('refresh'),
    });
    expect(result).toBe('success');
    expect(order).toEqual(['sync', 'refresh']);
  });

  it('erro numa parte não impede a outra e só vai para o log', async () => {
    const warn = quiet();
    const refreshAgent = vi.fn(async () => undefined);
    const result = await runBackgroundSync({
      isSignedIn: async () => true,
      sync: async () => {
        throw new Error('sem rede');
      },
      refreshAgent,
    });
    expect(result).toBe('failed');
    expect(refreshAgent).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith('Segundo plano: falha ao enviar', expect.any(Error));
    warn.mockRestore();
  });

  it('falha ao ler a sessão: failed, sem enviar', async () => {
    const warn = quiet();
    const sync = vi.fn(async () => undefined);
    const result = await runBackgroundSync({
      isSignedIn: async () => {
        throw new Error('keystore');
      },
      sync,
      refreshAgent: async () => undefined,
    });
    expect(result).toBe('failed');
    expect(sync).not.toHaveBeenCalled();
    warn.mockRestore();
  });

  it('com a fila SQLite e o transporte falso: o pendente sai', async () => {
    const db = nodeDb();
    await migrateOutbox(db, async () => null);
    const store = new SqliteOutboxStore(db, () => {});
    await store.add(makeItem({ photoPaths: [], photoKeys: [] }));
    const transport = new FakeTransport();
    const result = await runBackgroundSync({
      isSignedIn: async () => true,
      sync: async () => {
        await processOutbox({
          store,
          transport,
          connection: fakeConnection(),
          device: () => ({ platform: 'android', appVersion: '1.0.0', model: 'X' }),
        });
      },
      refreshAgent: async () => undefined,
    });
    expect(result).toBe('success');
    expect(transport.sent).toHaveLength(1);
    expect((await store.list())[0]?.status).toBe('done');
  });
});

describe('shouldRunInBackground (#22)', () => {
  it('registra com sessão de agente ou com envios esperando; nunca sem sessão', () => {
    expect(shouldRunInBackground({ signedIn: true, isAgent: true, waitingSends: 0 })).toBe(true);
    expect(shouldRunInBackground({ signedIn: true, isAgent: false, waitingSends: 2 })).toBe(true);
    expect(shouldRunInBackground({ signedIn: true, isAgent: false, waitingSends: 0 })).toBe(false);
    expect(shouldRunInBackground({ signedIn: false, isAgent: true, waitingSends: 5 })).toBe(false);
  });
});

describe('applyBackgroundRegistration (#22)', () => {
  const registry = (registered: boolean) => {
    const calls: string[] = [];
    return {
      calls,
      isRegistered: async () => registered,
      register: async () => void calls.push('register'),
      unregister: async () => void calls.push('unregister'),
    };
  };

  it('registra ao entrar e cancela ao sair; sem mudança, não chama nada', async () => {
    const off = registry(false);
    await applyBackgroundRegistration(true, off);
    expect(off.calls).toEqual(['register']);

    const on = registry(true);
    await applyBackgroundRegistration(false, on);
    expect(on.calls).toEqual(['unregister']);

    const same = registry(true);
    await applyBackgroundRegistration(true, same);
    await applyBackgroundRegistration(false, registry(false));
    expect(same.calls).toEqual([]);
  });
});

describe('createRegistrationQueue (#22)', () => {
  it('o cancelamento da saída não é passado por um registro em andamento', async () => {
    let registered = false;
    const calls: string[] = [];
    let release!: () => void;
    const slow = new Promise<void>((resolve) => (release = resolve));
    const set = createRegistrationQueue({
      isRegistered: async () => registered,
      register: async () => {
        await slow;
        registered = true;
        calls.push('register');
      },
      unregister: async () => {
        registered = false;
        calls.push('unregister');
      },
    });
    const on = set(true);
    const off = set(false);
    release();
    await Promise.all([on, off]);
    expect(calls).toEqual(['register', 'unregister']);
    expect(registered).toBe(false);
  });
});
