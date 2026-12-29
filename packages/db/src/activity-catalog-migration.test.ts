import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from './migrator.js';
import { TEST_OWNER_URL } from './test/urls.js';
import { resetTestDatabase } from './testing.js';

// Banco próprio: aplica as migrações até a 0071, grava prefeituras com as categorias antigas,
// ocorrências e solicitações, e só então aplica a 0072 e a 0073 (catálogo de atividades).

const LAST_BEFORE_ACTIVITIES = '0071_step_notice_skips_own_events';

function databaseUrl(name: string): string {
  const url = new URL(TEST_OWNER_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

const url = databaseUrl('alocidadao_activity_catalog_migration_test');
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

const POINT = `ST_SetSRID(ST_MakePoint(-49.25, -16.68), 4326)`;

interface Legacy {
  tenantA: string;
  tenantB: string;
  categories: Record<string, string>;
  requests: Record<string, string>;
  occurrences: Record<string, string>;
  workflowId: string;
}

async function insertLegacy(client: pg.Client): Promise<Legacy> {
  const tenant = async (code: string) => {
    const row = await client.query<{ id: string }>(
      `insert into tenants (name, display_name, city, state, ibge_code, status)
       values ($1, $2, $3, 'GO', $4, 'active') returning id`,
      [`Município ${code}`, `Prefeitura ${code}`, `Cidade ${code}`, code],
    );
    return row.rows[0]!.id;
  };
  const tenantA = await tenant('5299981');
  const tenantB = await tenant('5299982');
  const citizen = await client.query<{ id: string }>(
    `insert into users (name, phone) values ('Cidadão Migrado', '+5562999990001') returning id`,
  );
  const citizenId = citizen.rows[0]!.id;

  await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantA]);
  const dept = await client.query<{ id: string }>(
    `insert into departments (tenant_id, name) values ($1, 'Obras') returning id`,
    [tenantA],
  );
  const departmentId = dept.rows[0]!.id;
  const workflow = await client.query<{ id: string }>(
    `insert into workflows (tenant_id, name) values ($1, 'Buraco na Via') returning id`,
    [tenantA],
  );
  const workflowId = workflow.rows[0]!.id;

  const categories: Record<string, string> = {};
  const legacyNames = [
    'Buraco na via',
    'Calçada',
    'Iluminação',
    'Esgoto',
    'Lixo e entulho',
    'Poda de árvore',
    'Sinalização',
    'Animal',
    'Outro',
    'Vazamento de gás',
  ];
  for (const name of legacyNames) {
    const row = await client.query<{ id: string }>(
      `insert into categories (tenant_id, department_id, name, default_deadline_days, workflow_id)
       values ($1, $2, $3, $4, $5) returning id`,
      [
        tenantA,
        departmentId,
        name,
        name === 'Buraco na via' ? 5 : 7,
        name === 'Buraco na via' ? workflowId : null,
      ],
    );
    categories[name] = row.rows[0]!.id;
  }

  const occurrences: Record<string, string> = {};
  const requests: Record<string, string> = {};
  const report = async (
    key: string,
    category: string,
    extra: Record<string, unknown> = {},
    description = `Relato ${key}`,
  ) => {
    const occurrence = await client.query<{ id: string }>(
      `insert into occurrences (tenant_id, category_id, location, status)
       values ($1, $2, ${POINT}, 'triage') returning id`,
      [tenantA, categories[category]],
    );
    occurrences[key] = occurrence.rows[0]!.id;
    const request = await client.query<{ id: string }>(
      `insert into requests (tenant_id, citizen_id, category_id, occurrence_id, description,
         location, gps_location, extra)
       values ($1, $2, $3, $4, $5, ${POINT}, ${POINT}, $6) returning id`,
      [
        tenantA,
        citizenId,
        categories[category],
        occurrences[key],
        description,
        JSON.stringify(extra),
      ],
    );
    requests[key] = request.rows[0]!.id;
  };
  await report('buraco', 'Buraco na via', {
    answers: [
      {
        questionId: 'a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1',
        text: 'No meio?',
        risk: true,
        answer: true,
      },
    ],
  });
  await report('calcada', 'Calçada');
  await report('iluminacao', 'Iluminação');
  await report('esgoto', 'Esgoto', {}, 'Esgoto a céu aberto');
  await report('gas', 'Vazamento de gás', {}, 'Cheiro de gás na rua');
  await report('poda', 'Poda de árvore');

  // Outra prefeitura: só categorias sem uso, que somem.
  await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantB]);
  const deptB = await client.query<{ id: string }>(
    `insert into departments (tenant_id, name) values ($1, 'Obras') returning id`,
    [tenantB],
  );
  await client.query(
    `insert into categories (tenant_id, department_id, name) values ($1, $2, 'Buraco na via'), ($1, $2, 'Iluminação')`,
    [tenantB, deptB.rows[0]!.id],
  );

  return { tenantA, tenantB, categories, requests, occurrences, workflowId };
}

interface Snapshot {
  categories: {
    id: string;
    tenant_id: string;
    name: string;
    activity: string;
    workflow_id: string | null;
    default_deadline_days: number;
    icon: string;
  }[];
  requests: {
    id: string;
    category_id: string;
    occurrence_id: string;
    problem: string | null;
    problem_other: boolean;
    has_risk: boolean;
    extra: Record<string, unknown>;
    description: string;
  }[];
  occurrences: { id: string; category_id: string }[];
}

async function snapshot(client: pg.Client): Promise<Snapshot> {
  const categories = await client.query(
    `select c.id, c.tenant_id, c.name, a.name as activity, c.workflow_id, c.default_deadline_days, c.icon
     from categories c join activities a on a.id = c.activity_id
     order by c.tenant_id, c.name`,
  );
  const requests = await client.query(
    `select r.id, r.category_id, r.occurrence_id, p.name as problem, r.problem_other, r.has_risk,
       r.extra, r.description
     from requests r left join problems p on p.id = r.problem_id order by r.id`,
  );
  const occurrences = await client.query('select id, category_id from occurrences order by id');
  return {
    categories: categories.rows,
    requests: requests.rows,
    occurrences: occurrences.rows,
  } as Snapshot;
}

describe('migração para o catálogo de atividades (0072 e 0073)', () => {
  it('une as categorias na liberação da atividade, sem perder ocorrências nem solicitações', async () => {
    folder = await migrationsUpTo(LAST_BEFORE_ACTIVITIES);
    await resetTestDatabase(url, folder);

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    let legacy: Legacy;
    let riskBefore: Map<string, boolean>;
    try {
      await client.query('BEGIN');
      legacy = await insertLegacy(client);
      await client.query('COMMIT');
      const risk = await client.query<{ id: string; has_risk: boolean }>(
        'select id, has_risk from requests',
      );
      riskBefore = new Map(risk.rows.map((row) => [row.id, row.has_risk]));
    } finally {
      await client.end();
    }

    await runMigrations(url);

    const after = new pg.Client({ connectionString: url });
    await after.connect();
    try {
      const state = await snapshot(after);
      const { tenantA, tenantB, categories, requests, occurrences, workflowId } = legacy;

      // Prefeitura A: uma liberação por atividade com ocorrência; a categoria sem uso sumiu.
      const ofA = state.categories.filter((row) => row.tenant_id === tenantA);
      expect(ofA.map((row) => row.name).toSorted()).toEqual([
        'Arborização',
        'Drenagem e Chuvas',
        'Elogios e Sugestões',
        'Iluminação Pública',
        'Pavimentação e Vias',
      ]);
      for (const row of ofA) expect(row.activity).toBe(row.name);
      // Buraco e Calçada viraram a liberação do Buraco (a que tem workflow), com prazo e workflow.
      const paving = ofA.find((row) => row.name === 'Pavimentação e Vias')!;
      expect(paving).toMatchObject({
        id: categories['Buraco na via'],
        workflow_id: workflowId,
        default_deadline_days: 5,
        icon: 'construction',
      });
      // Prefeitura B: nada tinha uso, nada foi liberado.
      expect(state.categories.filter((row) => row.tenant_id === tenantB)).toEqual([]);

      // Nenhuma ocorrência ou solicitação perdida; a calçada passou para a liberação do Buraco.
      expect(state.occurrences).toHaveLength(6);
      expect(state.requests).toHaveLength(6);
      const occurrence = (key: string) =>
        state.occurrences.find((row) => row.id === occurrences[key])!;
      expect(occurrence('calcada').category_id).toBe(categories['Buraco na via']);
      const request = (key: string) => state.requests.find((row) => row.id === requests[key])!;
      expect(request('calcada')).toMatchObject({
        category_id: categories['Buraco na via'],
        occurrence_id: occurrences['calcada'],
        problem: 'Manutenção de calçada pública',
        problem_other: false,
      });
      expect(request('buraco')).toMatchObject({ problem: 'Tapa-buraco', problem_other: false });
      expect(request('iluminacao')).toMatchObject({ problem: 'Lâmpada queimada' });
      expect(request('poda')).toMatchObject({
        problem: 'Poda de árvore (risco de queda ou encostando na fiação)',
      });
      // Esgoto e a categoria criada à mão ficam em "Outro", com a descrição original.
      expect(request('esgoto')).toMatchObject({
        problem: null,
        problem_other: true,
        description: 'Esgoto a céu aberto',
      });
      expect(request('gas')).toMatchObject({ problem: null, problem_other: true });
      expect(state.categories.find((row) => row.id === request('gas').category_id)?.name).toBe(
        'Elogios e Sugestões',
      );

      // A cópia do problema não traz risco novo: has_risk igual ao de antes.
      expect(request('buraco').extra).toMatchObject({
        problem: { name: 'Tapa-buraco', risk: false, other: false },
      });
      expect(request('esgoto').extra).toMatchObject({
        problem: { id: null, name: 'Outro', risk: false, other: true },
      });
      for (const row of state.requests) expect(row.has_risk).toBe(riskBefore.get(row.id));
      expect(request('buraco').has_risk).toBe(true);

      // O modelo do Buraco sugere a atividade nova.
      const template = await after.query<{ suggested_category: string }>(
        `select suggested_category from workflow_templates where suggested_category is not null`,
      );
      expect(template.rows.map((row) => row.suggested_category)).toEqual(['Pavimentação e Vias']);

      // Rodar a 0073 de novo não muda nada.
      const sql = await readFile(join(MIGRATIONS_FOLDER, '0073_activity_catalog_data.sql'), 'utf8');
      await after.query('BEGIN');
      for (const statement of sql.split('--> statement-breakpoint')) {
        if (statement.trim()) await after.query(statement);
      }
      await after.query('COMMIT');
      expect(await snapshot(after)).toEqual(state);
      const counts = await after.query<{ a: string; p: string; f: string; g: string }>(
        `select (select count(*) from activities) a, (select count(*) from problems) p,
           (select count(*) from forms) f, (select count(*) from activity_groups) g`,
      );
      expect(counts.rows[0]).toEqual({ a: '39', p: '88', f: '10', g: '11' });
    } finally {
      await after.end();
    }
  });
});
