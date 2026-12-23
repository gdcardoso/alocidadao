import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './client.js';

/** Pasta das migrações do pacote. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));

/**
 * Aplica as migrações pendentes. Use a conexão do dono do banco, não a de app_user.
 * `migrationsFolder` só muda nos testes que aplicam as migrações em etapas.
 */
export async function runMigrations(
  ownerConnectionString: string,
  migrationsFolder = MIGRATIONS_FOLDER,
): Promise<void> {
  const { db, pool } = createDatabase(ownerConnectionString);
  // Migrações de dados avisam o que fizeram com RAISE NOTICE (ex.: 0058); vai para o log da
  // publicação.
  pool.on('connect', (client) => {
    client.on('notice', (notice) => {
      // Só RAISE NOTICE das migrações (código 00000); avisos do próprio Postgres, como nome de
      // restrição truncado, ficam de fora.
      if (notice.code === '00000') console.info(`[migração] ${notice.message}`);
    });
  });
  try {
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
