import { cp, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import {
  COMMIT_AFTER_MARKER,
  MIGRATIONS_FOLDER,
  migrationBatches,
  runMigrations,
  type MigrationJournal,
} from './migrator.js';
import { TEST_OWNER_URL } from './test/urls.js';
import { resetTestDatabase } from './testing.js';

function journalOf(tags: string[]): MigrationJournal {
  return {
    entries: tags.map((tag, idx) => ({ idx, tag, when: idx, version: '7', breakpoints: true })),
  };
}

describe('migrationBatches', () => {
  it('keeps everything in one batch without markers', () => {
    expect(migrationBatches(journalOf(['a', 'b', 'c']), () => 'select 1;')).toEqual([
      ['a', 'b', 'c'],
    ]);
  });

  it('closes a batch after each marked migration', () => {
    const sql: Record<string, string> = {
      a: 'select 1;',
      b: `-- comentário\n${COMMIT_AFTER_MARKER}\nalter type x add value 'y';`,
      c: 'select 1;',
      d: `  ${COMMIT_AFTER_MARKER}  `,
    };
    expect(migrationBatches(journalOf(['a', 'b', 'c', 'd']), (tag) => sql[tag]!)).toEqual([
      ['a', 'b'],
      ['c', 'd'],
    ]);
  });

  it('ignores the marker when it is not alone on its line', () => {
    const sql = `select '${COMMIT_AFTER_MARKER}';`;
    expect(migrationBatches(journalOf(['a', 'b']), () => sql)).toEqual([['a', 'b']]);
  });
});

// Banco próprio, como um banco que já existe (homologação): migra até a 0062 e só depois aplica o
// resto, mais uma migração de teste que usa o valor de enum criado pela 0063. Num banco vazio o
// Postgres aceitaria mesmo sem lote, porque o tipo nasce na mesma transação.

function databaseUrl(name: string): string {
  const url = new URL(TEST_OWNER_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

const url = databaseUrl('alocidadao_migrator_test');
const folders: string[] = [];

/** Cópia das migrações com uma migração extra que usa `pending_utility` logo de cara. */
async function folderWithUsage(keepMarker: boolean): Promise<string> {
  const dir = await copyOfMigrations();
  if (!keepMarker) {
    // Sem nenhum marcador (o da 0063 e os seguintes, como o da 0066): um lote só, como antes.
    for (const file of await readdir(dir)) {
      if (!file.endsWith('.sql')) continue;
      const path = join(dir, file);
      const sql = await readFile(path, 'utf8');
      if (sql.includes(COMMIT_AFTER_MARKER)) {
        await writeFile(path, sql.replace(COMMIT_AFTER_MARKER, '-- sem marcador'));
      }
    }
  }
  const tag = '9999_uses_pending_utility';
  await writeFile(
    join(dir, `${tag}.sql`),
    `CREATE TABLE enum_usage_probe (s request_status NOT NULL DEFAULT 'pending_utility');--> statement-breakpoint
INSERT INTO enum_usage_probe DEFAULT VALUES;`,
  );
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as MigrationJournal;
  const last = journal.entries.at(-1)!;
  journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag });
  await writeFile(journalPath, JSON.stringify(journal));
  return dir;
}

async function copyOfMigrations(): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'alocidadao-migrator-'));
  folders.push(dir);
  await cp(MIGRATIONS_FOLDER, dir, { recursive: true });
  return dir;
}

/** Banco migrado até a 0062, com o tipo `request_status` já existente e commitado. */
async function databaseBefore0063(): Promise<void> {
  const dir = await copyOfMigrations();
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as MigrationJournal;
  const last = journal.entries.findIndex((e) => e.tag === '0062_offline_field_time_and_reports');
  journal.entries = journal.entries.slice(0, last + 1);
  await writeFile(journalPath, JSON.stringify(journal));
  await resetTestDatabase(url, dir);
}

afterAll(async () => {
  for (const dir of folders) await rm(dir, { recursive: true, force: true });
  const admin = new pg.Client({ connectionString: databaseUrl('postgres') });
  await admin.connect();
  try {
    await admin.query('DROP DATABASE IF EXISTS alocidadao_migrator_test');
  } finally {
    await admin.end();
  }
});

describe('runMigrations in batches', () => {
  it('lets a later migration use the enum value added by a marked migration', async () => {
    await databaseBefore0063();
    await runMigrations(url, await folderWithUsage(true));

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      const probe = await client.query<{ s: string }>('SELECT s FROM enum_usage_probe');
      expect(probe.rows).toEqual([{ s: 'pending_utility' }]);
      const occurrence = await client.query<{ ok: boolean }>(
        `SELECT 'pending_utility' = ANY (enum_range(NULL::occurrence_status)::text[]) AS ok`,
      );
      expect(occurrence.rows[0]!.ok).toBe(true);
    } finally {
      await client.end();
    }
  });

  it('fails the same migrations without the marker (the reason the batches exist)', async () => {
    await databaseBefore0063();
    const error = await runMigrations(url, await folderWithUsage(false)).then(
      () => null,
      (e: unknown) => e as { cause?: { message?: string } },
    );
    // O drizzle embrulha o erro ("Failed query"); a causa é a do Postgres.
    expect(error?.cause?.message).toMatch(/unsafe use of new value "pending_utility"/);
  });
});
