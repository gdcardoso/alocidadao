import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from './migrator.js';
import { TEST_OWNER_URL } from './test/urls.js';
import { resetTestDatabase } from './testing.js';

// Aplica as migrações até 0048, insere prefeitura + setores + ocorrências em vários status
// e então aplica 0049–0052 provando que nenhum dado é perdido e tudo recebe instância no fluxo padrão.

const LAST_BEFORE_WORKFLOW = '0048_device_details';

function databaseUrl(name: string): string {
  const url = new URL(TEST_OWNER_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

const url = databaseUrl('alocidadao_workflow_migration_test');
let folder: string | undefined;

async function migrationsUpTo(lastTag: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'alocidadao-wf-migrations-'));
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

describe('migração de dados para workflow padrão', () => {
  it('cria posto central, workflow padrão v1 e instâncias para ocorrências existentes', async () => {
    folder = await migrationsUpTo(LAST_BEFORE_WORKFLOW);
    await resetTestDatabase(url, folder);

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    let tenantId: string;
    let deptId: string;
    let triageOccId: string;
    let reviewOccId: string;
    let completedOccId: string;
    try {
      await client.query('BEGIN');
      const tenant = await client.query<{ id: string }>(
        `insert into tenants (name, display_name, city, state, ibge_code, status)
         values ('Município Migrado', 'Prefeitura Migrada', 'Migrada', 'GO', '5299991', 'active')
         returning id`,
      );
      tenantId = tenant.rows[0]!.id;
      await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantId]);
      const dept = await client.query<{ id: string }>(
        `insert into departments (tenant_id, name) values ($1, 'Obras') returning id`,
        [tenantId],
      );
      deptId = dept.rows[0]!.id;
      const team = await client.query<{ id: string }>(
        `insert into teams (tenant_id, department_id, name) values ($1, $2, 'Equipe 1') returning id`,
        [tenantId, deptId],
      );
      const cat = await client.query<{ id: string }>(
        `insert into categories (tenant_id, department_id, name) values ($1, $2, 'Buraco') returning id`,
        [tenantId, deptId],
      );
      const point = `ST_SetSRID(ST_MakePoint(-49.25, -16.68), 4326)`;

      const occTriage = await client.query<{ id: string }>(
        `insert into occurrences (tenant_id, category_id, location, status)
         values ($1, $2, ${point}, 'triage') returning id`,
        [tenantId, cat.rows[0]!.id],
      );
      triageOccId = occTriage.rows[0]!.id;

      const occReview = await client.query<{ id: string }>(
        `insert into occurrences (tenant_id, category_id, location, status)
         values ($1, $2, ${point}, 'in_progress') returning id`,
        [tenantId, cat.rows[0]!.id],
      );
      reviewOccId = occReview.rows[0]!.id;
      await client.query(
        `insert into work_orders (tenant_id, occurrence_id, team_id, status)
         values ($1, $2, $3, 'awaiting_review')`,
        [tenantId, reviewOccId, team.rows[0]!.id],
      );

      const occCompleted = await client.query<{ id: string }>(
        `insert into occurrences (tenant_id, category_id, location, status)
         values ($1, $2, ${point}, 'completed') returning id`,
        [tenantId, cat.rows[0]!.id],
      );
      completedOccId = occCompleted.rows[0]!.id;

      await client.query('COMMIT');
    } finally {
      await client.end();
    }

    await runMigrations(url);

    const after = new pg.Client({ connectionString: url });
    await after.connect();
    try {
      // A 0051 grava "Posto central…"; a 0057 troca pelo termo da interface (#8).
      const central = await after.query<{ name: string; kind: string; description: string }>(
        `select name, kind::text, description from departments where tenant_id = $1 and kind = 'central'`,
        [tenantId],
      );
      expect(central.rows).toEqual([
        { name: 'Prefeitura', kind: 'central', description: 'Secretaria central da prefeitura' },
      ]);

      const instances = await after.query<{
        occurrence_id: string;
        step_key: string;
        current_department_id: string | null;
        closed: boolean;
      }>(
        `select ow.occurrence_id, ws.key as step_key, ow.current_department_id, (ow.closed_at is not null) as closed
         from occurrence_workflows ow
         join workflow_steps ws on ws.id = ow.current_step_id
         where ow.tenant_id = $1`,
        [tenantId],
      );
      const byOcc = Object.fromEntries(
        instances.rows.map((r) => [
          r.occurrence_id,
          { stepKey: r.step_key, deptId: r.current_department_id, closed: r.closed },
        ]),
      );
      expect(byOcc).toEqual({
        [triageOccId]: { stepKey: 'triagem', deptId, closed: false },
        [reviewOccId]: { stepKey: 'revisao', deptId, closed: false },
        [completedOccId]: { stepKey: 'concluida', deptId: null, closed: true },
      });
    } finally {
      await after.end();
    }
  }, 30_000);
});
