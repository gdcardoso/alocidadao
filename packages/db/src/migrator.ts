import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { migrate } from 'drizzle-orm/node-postgres/migrator';
import { createDatabase } from './client.js';

/** Pasta das migrações do pacote. */
export const MIGRATIONS_FOLDER = fileURLToPath(new URL('../migrations', import.meta.url));

/**
 * Marcador, numa linha própria da migração, que fecha um lote: o que vem depois roda numa nova
 * transação. Serve para `ALTER TYPE ... ADD VALUE`, porque o Postgres não deixa usar um valor de
 * enum na mesma transação que o criou, e o drizzle aplica as migrações pendentes numa só.
 *
 * Os lotes não são atômicos entre si: se um lote falhar, os anteriores já ficaram commitados.
 * Por isso a migração marcada (e tudo antes dela) precisa ser inofensiva para a versão anterior
 * da aplicação, como um `ADD VALUE` que ninguém usa ainda.
 */
export const COMMIT_AFTER_MARKER = '-- migrator: commit-after';

export type MigrationJournal = {
  entries: { idx: number; tag: string; when: number; version: string; breakpoints: boolean }[];
};

/**
 * Divide o journal em lotes. Cada migração com o marcador fecha um lote; o último lote leva o
 * resto. Devolve as tags de cada lote, na ordem (nunca um lote vazio).
 */
export function migrationBatches(
  journal: MigrationJournal,
  readSql: (tag: string) => string,
): string[][] {
  const batches: string[][] = [[]];
  for (const entry of journal.entries) {
    batches.at(-1)!.push(entry.tag);
    const marked = readSql(entry.tag)
      .split('\n')
      .some((line) => line.trim() === COMMIT_AFTER_MARKER);
    if (marked) batches.push([]);
  }
  if (batches.length > 1 && batches.at(-1)!.length === 0) batches.pop();
  return batches;
}

async function readJournal(folder: string): Promise<MigrationJournal> {
  const text = await readFile(join(folder, 'meta', '_journal.json'), 'utf8');
  return JSON.parse(text) as MigrationJournal;
}

/**
 * Cópia mínima da pasta de migrações (só os `.sql` e o journal, sem os snapshots) com o journal
 * cortado em `lastTag` (inclusive). Fica em `os.tmpdir()`, que precisa ser gravável.
 */
async function folderUpTo(
  folder: string,
  journal: MigrationJournal,
  lastTag: string,
): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'alocidadao-migrations-'));
  const entries = journal.entries.slice(
    0,
    journal.entries.findIndex((entry) => entry.tag === lastTag) + 1,
  );
  await mkdir(join(dir, 'meta'));
  for (const entry of entries) {
    await copyFile(join(folder, `${entry.tag}.sql`), join(dir, `${entry.tag}.sql`));
  }
  await writeFile(join(dir, 'meta', '_journal.json'), JSON.stringify({ ...journal, entries }));
  return dir;
}

/**
 * Aplica as migrações pendentes. Use a conexão do dono do banco, não a de app_user.
 * `migrationsFolder` só muda nos testes que aplicam as migrações em etapas.
 *
 * Aplica em lotes (ver `COMMIT_AFTER_MARKER`): cada lote é uma chamada do drizzle, com seu
 * commit; as migrações já aplicadas são puladas pelo próprio drizzle.
 */
export async function runMigrations(
  ownerConnectionString: string,
  migrationsFolder = MIGRATIONS_FOLDER,
): Promise<void> {
  const journal = await readJournal(migrationsFolder);
  const sqlByTag = new Map<string, string>();
  for (const entry of journal.entries) {
    sqlByTag.set(entry.tag, await readFile(join(migrationsFolder, `${entry.tag}.sql`), 'utf8'));
  }
  const batches = migrationBatches(journal, (tag) => sqlByTag.get(tag)!);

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
    // Os lotes antes do último rodam de uma cópia com o journal cortado; o último, da pasta real.
    for (const batch of batches.slice(0, -1)) {
      const dir = await folderUpTo(migrationsFolder, journal, batch.at(-1)!);
      try {
        await migrate(db, { migrationsFolder: dir });
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
    await migrate(db, { migrationsFolder });
  } finally {
    await pool.end();
  }
}
