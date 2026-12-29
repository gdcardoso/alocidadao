import { sql } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { createDatabase } from './client.js';
import { TEST_OWNER_URL } from './test/urls.js';

describe('createDatabase', () => {
  const onIdleError = vi.fn();
  const handle = createDatabase(TEST_OWNER_URL, { onIdleError });
  // Outra conexão derruba a do pool, como o Postgres faz ao reiniciar.
  const killer = createDatabase(TEST_OWNER_URL);

  afterAll(async () => {
    await handle.pool.end();
    await killer.pool.end();
  });

  it('conexão parada que cai vai para o tratador, e o pool se recupera', async () => {
    const pidOf = async () =>
      (await handle.db.execute<{ pid: number }>(sql`select pg_backend_pid() as pid`)).rows[0]!.pid;
    const pid = await pidOf();

    await killer.db.execute(sql`select pg_terminate_backend(${pid})`);
    await vi.waitFor(() => expect(onIdleError).toHaveBeenCalledTimes(1));

    // Sem tratador o processo cairia; com ele, o próximo pedido abre outra conexão.
    expect(await pidOf()).not.toBe(pid);
  });
});
