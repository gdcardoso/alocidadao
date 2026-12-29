import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from './migrator.js';
import { TEST_OWNER_URL } from './test/urls.js';
import { resetTestDatabase } from './testing.js';

// Banco próprio: aplica as migrações até a 0058, grava categorias com os raios de antes e só então
// aplica o resto, como acontece num banco que já tinha prefeituras (#12).

const LAST_BEFORE_RADIUS = '0058_department_catalog';

function databaseUrl(name: string): string {
  const url = new URL(TEST_OWNER_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

const url = databaseUrl('alocidadao_pothole_radius_test');
let folder: string | undefined;

/** Cópia da pasta de migrações com o journal cortado em `lastTag`. */
async function migrationsUpTo(lastTag: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'alocidadao-migrations-'));
  await cp(MIGRATIONS_FOLDER, dir, { recursive: true });
  const journalPath = join(dir, 'meta', '_journal.json');
  const journal = JSON.parse(await readFile(journalPath, 'utf8')) as {
    entries: { idx: number; tag: string }[];
  };
  const last = journal.entries.findIndex((entry) => entry.tag === lastTag);
  if (last < 0) throw new Error(`Migração ${lastTag} não encontrada`);
  journal.entries = journal.entries.slice(0, last + 1);
  await writeFile(journalPath, JSON.stringify(journal));
  return dir;
}

afterAll(async () => {
  if (folder) await rm(folder, { recursive: true, force: true });
});

/** Cria uma prefeitura com a secretaria Obras e as categorias pedidas; devolve o id da prefeitura. */
async function insertTenant(
  client: pg.Client,
  ibgeCode: string,
  categories: { name: string; clusterRadiusM: number }[],
): Promise<string> {
  const tenant = await client.query<{ id: string }>(
    `insert into tenants (name, display_name, city, state, ibge_code, status)
     values ($1, $2, $3, 'GO', $4, 'active')
     returning id`,
    [`Município ${ibgeCode}`, `Prefeitura ${ibgeCode}`, `Cidade ${ibgeCode}`, ibgeCode],
  );
  const tenantId = tenant.rows[0]!.id;
  await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
  const department = await client.query<{ id: string }>(
    `insert into departments (tenant_id, name) values ($1, 'Obras') returning id`,
    [tenantId],
  );
  for (const category of categories) {
    await client.query(
      `insert into categories (tenant_id, department_id, name, cluster_radius_m)
       values ($1, $2, $3, $4)`,
      [tenantId, department.rows[0]!.id, category.name, category.clusterRadiusM],
    );
  }
  return tenantId;
}

describe('migração do raio do Buraco na via', () => {
  it('passa para 30 m só o "Buraco na via" que ainda está nos 15 m', async () => {
    folder = await migrationsUpTo(LAST_BEFORE_RADIUS);
    await resetTestDatabase(url, folder);

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    let untouched: string;
    let edited: string;
    let spelled: string;
    try {
      await client.query('BEGIN');
      untouched = await insertTenant(client, '0000059', [
        { name: 'Buraco na via', clusterRadiusM: 15 },
        { name: 'Iluminação', clusterRadiusM: 15 },
        { name: 'Calçada', clusterRadiusM: 20 },
      ]);
      edited = await insertTenant(client, '0000060', [
        { name: 'Buraco na via', clusterRadiusM: 40 },
      ]);
      spelled = await insertTenant(client, '0000061', [
        { name: '  BURACO  na Via ', clusterRadiusM: 15 },
      ]);
      await client.query('COMMIT');
    } finally {
      await client.end();
    }

    // Só até a 0059: a 0073 troca as categorias antigas pelas atividades do catálogo.
    const upToRadius = await migrationsUpTo('0059_pothole_cluster_radius');
    try {
      await runMigrations(url, upToRadius);
      // Rodar de novo não muda nada (o journal já registra a 0059).
      await runMigrations(url, upToRadius);
    } finally {
      await rm(upToRadius, { recursive: true, force: true });
    }

    const after = new pg.Client({ connectionString: url });
    await after.connect();
    try {
      const rows = await after.query<{ tenant_id: string; name: string; cluster_radius_m: number }>(
        'select tenant_id, name, cluster_radius_m from categories order by tenant_id, name',
      );
      const radius = (tenantId: string, name: string) =>
        rows.rows.find((row) => row.tenant_id === tenantId && row.name === name)?.cluster_radius_m;
      expect(radius(untouched, 'Buraco na via')).toBe(30);
      expect(radius(untouched, 'Iluminação')).toBe(15);
      expect(radius(untouched, 'Calçada')).toBe(20);
      expect(radius(edited, 'Buraco na via')).toBe(40);
      expect(radius(spelled, '  BURACO  na Via ')).toBe(30);
    } finally {
      await after.end();
    }
  }, 30_000);
});
