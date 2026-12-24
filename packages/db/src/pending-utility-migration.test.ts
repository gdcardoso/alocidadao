import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_WORKFLOW_DEFINITION, PENDING_UTILITY_STEP_KEY } from '@alocidadao/shared';
import pg from 'pg';
import { afterAll, describe, expect, it } from 'vitest';
import { MIGRATIONS_FOLDER, runMigrations } from './migrator.js';
import { TEST_OWNER_URL } from './test/urls.js';
import { resetTestDatabase } from './testing.js';

// Banco próprio: aplica as migrações até a 0062, monta prefeituras com o Fluxo padrão publicado e
// rascunhos, e só então aplica o resto (0063 e 0064), como acontece num banco que já tinha
// prefeituras (#14).

const LAST_BEFORE_PENDING = '0062_offline_field_time_and_reports';

function databaseUrl(name: string): string {
  const url = new URL(TEST_OWNER_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

const url = databaseUrl('alocidadao_pending_utility_test');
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
  const admin = new pg.Client({ connectionString: databaseUrl('postgres') });
  await admin.connect();
  try {
    await admin.query('DROP DATABASE IF EXISTS alocidadao_pending_utility_test');
  } finally {
    await admin.end();
  }
});

/** Prefeitura nova: o gatilho provisiona o Fluxo padrão publicado. Devolve o id. */
async function insertTenant(client: pg.Client, ibgeCode: string): Promise<string> {
  const tenant = await client.query<{ id: string }>(
    `insert into tenants (name, display_name, city, state, ibge_code, status)
     values ($1, $2, $3, 'GO', $4, 'active')
     returning id`,
    [`Município ${ibgeCode}`, `Prefeitura ${ibgeCode}`, `Cidade ${ibgeCode}`, ibgeCode],
  );
  return tenant.rows[0]!.id;
}

/**
 * Rascunho (v2) do Fluxo padrão com as etapas da publicada cujas chaves estão em `keys`
 * (todas, sem `keys`). Devolve o id da versão.
 */
async function insertDraft(client: pg.Client, tenantId: string, keys?: string[]): Promise<string> {
  const draft = await client.query<{ id: string }>(
    `insert into workflow_versions (tenant_id, workflow_id, version_number, status)
     select w.tenant_id, w.id, 2, 'draft' from workflows w
     where w.tenant_id = $1 and w.is_default
     returning id`,
    [tenantId],
  );
  const draftId = draft.rows[0]!.id;
  await client.query(
    `insert into workflow_steps
       (tenant_id, version_id, key, name, step_type, use_category_department, public_status,
        sla_days, is_initial, visible_to_citizen, position, sort_order)
     select s.tenant_id, $2, s.key, s.name, s.step_type, s.use_category_department, s.public_status,
        s.sla_days, s.is_initial, s.visible_to_citizen, s.position, s.sort_order
     from workflow_steps s
     join workflow_versions v on v.id = s.version_id
     join workflows w on w.id = v.workflow_id
     where s.tenant_id = $1 and w.is_default and v.status = 'published'
       and ($3::text[] is null or s.key = any($3::text[]))`,
    [tenantId, draftId, keys ?? null],
  );
  return draftId;
}

/**
 * Ocorrência aberta na etapa de triagem da versão dada, como a 0051 cria. Devolve o id da
 * ocorrência.
 */
async function insertOpenOccurrence(
  client: pg.Client,
  tenantId: string,
  versionId: string,
): Promise<string> {
  await client.query(`select set_config('app.tenant_id', $1, false)`, [tenantId]);
  const department = await client.query<{ id: string }>(
    `insert into departments (tenant_id, name) values ($1, 'Obras') returning id`,
    [tenantId],
  );
  const category = await client.query<{ id: string }>(
    `insert into categories (tenant_id, department_id, name) values ($1, $2, 'Buraco na via')
     returning id`,
    [tenantId, department.rows[0]!.id],
  );
  const occurrence = await client.query<{ id: string }>(
    `insert into occurrences (tenant_id, category_id, location, status)
     values ($1, $2, ST_SetSRID(ST_MakePoint(-49.25, -16.68), 4326), 'triage')
     returning id`,
    [tenantId, category.rows[0]!.id],
  );
  await client.query(
    `insert into occurrence_workflows
       (tenant_id, occurrence_id, version_id, current_step_id, current_department_id, entered_at)
     select $1, $2, $3, s.id, $4, now() from workflow_steps s
     where s.version_id = $3 and s.key = 'triagem'`,
    [tenantId, occurrence.rows[0]!.id, versionId, department.rows[0]!.id],
  );
  return occurrence.rows[0]!.id;
}

type StepRow = {
  key: string;
  name: string;
  step_type: string;
  use_category_department: boolean;
  public_status: string;
  sla_days: number | null;
  visible_to_citizen: boolean;
};
type TransitionRow = {
  from_key: string;
  to_key: string;
  key: string;
  label: string;
  trigger: string;
  allowed_actors: string[];
  requirements: Record<string, boolean>;
  visible_to_citizen: boolean;
  sort_order: number;
};

async function stepsOf(client: pg.Client, versionId: string): Promise<StepRow[]> {
  const rows = await client.query<StepRow>(
    `select key, name, step_type, use_category_department, public_status, sla_days,
            visible_to_citizen
     from workflow_steps where version_id = $1 order by sort_order, key`,
    [versionId],
  );
  return rows.rows;
}

async function transitionsOf(client: pg.Client, versionId: string): Promise<TransitionRow[]> {
  const rows = await client.query<TransitionRow>(
    `select f.key as from_key, t2.key as to_key, t.key, t.label, t.trigger, t.allowed_actors,
            t.requirements, t.visible_to_citizen, t.sort_order
     from workflow_transitions t
     join workflow_steps f on f.id = t.from_step_id
     join workflow_steps t2 on t2.id = t.to_step_id
     where t.version_id = $1
     order by f.key, t.sort_order, t.key`,
    [versionId],
  );
  return rows.rows;
}

async function publishedVersion(client: pg.Client, tenantId: string): Promise<string> {
  const row = await client.query<{ id: string }>(
    `select v.id from workflow_versions v join workflows w on w.id = v.workflow_id
     where v.tenant_id = $1 and w.is_default and v.status = 'published'`,
    [tenantId],
  );
  return row.rows[0]!.id;
}

/** O jsonb do Postgres reordena as chaves; compara pela mesma ordem. */
function sortedKeys(value: object): Record<string, unknown> {
  return Object.fromEntries(Object.entries(value).toSorted(([a], [b]) => a.localeCompare(b)));
}

const PENDING_STEP = {
  key: PENDING_UTILITY_STEP_KEY,
  name: 'Pendente (concessionária)',
  step_type: 'review',
  use_category_department: true,
  public_status: 'pending_utility',
  sla_days: null,
  visible_to_citizen: false,
};

describe('migração da etapa Pendente (concessionária)', () => {
  it('soma a etapa ao Fluxo padrão publicado e aos rascunhos, uma vez só', async () => {
    folder = await migrationsUpTo(LAST_BEFORE_PENDING);
    await resetTestDatabase(url, folder);

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    let plain: string;
    let withDraft: string;
    let draft: string;
    let editedDraft: string;
    let archived: string;
    let archivedOccurrence: string;
    let before: { steps: number; transitions: number };
    try {
      plain = await insertTenant(client, '0000140');
      withDraft = await insertTenant(client, '0000141');
      draft = await insertDraft(client, withDraft);
      // Rascunho editado à mão, sem as etapas de base: fica como está.
      const edited = await insertTenant(client, '0000142');
      editedDraft = await insertDraft(client, edited, ['triagem', 'concluida']);
      // Ocorrência aberta presa à v1, que foi arquivada quando a v2 foi publicada sem migrar as
      // instâncias: a v1 também recebe a etapa.
      const republished = await insertTenant(client, '0000144');
      archived = await publishedVersion(client, republished);
      archivedOccurrence = await insertOpenOccurrence(client, republished, archived);
      const v2 = await insertDraft(client, republished);
      await client.query(`update workflow_versions set status = 'archived' where id = $1`, [
        archived,
      ]);
      await client.query(
        `update workflow_versions set status = 'published', published_at = now() where id = $1`,
        [v2],
      );
      const published = await publishedVersion(client, plain);
      before = {
        steps: (await stepsOf(client, published)).length,
        transitions: (await transitionsOf(client, published)).length,
      };
    } finally {
      await client.end();
    }

    await runMigrations(url);
    // Rodar de novo não muda nada (o journal já registra a 0064).
    await runMigrations(url);

    const after = new pg.Client({ connectionString: url });
    await after.connect();
    try {
      const published = await publishedVersion(after, plain);
      const steps = await stepsOf(after, published);
      expect(steps).toHaveLength(before.steps + 1);
      expect(steps.filter((s) => s.key === PENDING_UTILITY_STEP_KEY)).toEqual([PENDING_STEP]);

      const transitions = await transitionsOf(after, published);
      expect(transitions).toHaveLength(before.transitions + 6);
      const touching = transitions
        .filter(
          (t) => t.from_key === PENDING_UTILITY_STEP_KEY || t.to_key === PENDING_UTILITY_STEP_KEY,
        )
        .map((t) => [t.from_key, t.key, t.to_key, t.sort_order, t.visible_to_citizen]);
      expect(touching).toEqual([
        ['execucao', 'pendente_concessionaria', PENDING_UTILITY_STEP_KEY, 3, true],
        ['impedimento', 'pendente_concessionaria', PENDING_UTILITY_STEP_KEY, 4, true],
        [PENDING_UTILITY_STEP_KEY, 'retomar_execucao', 'execucao', 0, false],
        [PENDING_UTILITY_STEP_KEY, 'devolver_triagem', 'triagem', 1, false],
        [PENDING_UTILITY_STEP_KEY, 'recusar', 'recusada', 2, true],
        ['triagem', 'pendente_concessionaria', PENDING_UTILITY_STEP_KEY, 3, true],
      ]);

      const draftSteps = await stepsOf(after, draft);
      expect(draftSteps.filter((s) => s.key === PENDING_UTILITY_STEP_KEY)).toHaveLength(1);
      expect((await stepsOf(after, editedDraft)).map((s) => s.key)).toEqual([
        'triagem',
        'concluida',
      ]);

      // A versão arquivada com ocorrência aberta recebeu a etapa; a ocorrência ficou onde estava.
      expect(
        (await stepsOf(after, archived)).filter((s) => s.key === PENDING_UTILITY_STEP_KEY),
      ).toHaveLength(1);
      const instance = await after.query<{ key: string; version_id: string }>(
        `select s.key, ow.version_id from occurrence_workflows ow
         join workflow_steps s on s.id = ow.current_step_id
         where ow.occurrence_id = $1`,
        [archivedOccurrence],
      );
      expect(instance.rows).toEqual([{ key: 'triagem', version_id: archived }]);

      // Chamar a função de novo não duplica nada.
      const again = await after.query<{ added: boolean }>(
        `select workflow_add_pending_utility_step($1) as added`,
        [draft],
      );
      expect(again.rows[0]!.added).toBe(false);

      // A guarda de imutabilidade voltou a valer para as versões publicadas.
      const triggers = await after.query<{ tgname: string; tgenabled: string }>(
        `select tgname, tgenabled from pg_trigger
         where tgname in ('workflow_steps_immutability_guard', 'workflow_transitions_immutability_guard')
         order by tgname`,
      );
      expect(triggers.rows.map((t) => t.tgenabled)).toEqual(['O', 'O']);
      await expect(
        after.query(
          `update workflow_steps set name = 'Outra' where version_id = $1 and key = 'triagem'`,
          [published],
        ),
      ).rejects.toThrow(/workflow_version_immutable/);
    } finally {
      await after.end();
    }
  }, 60_000);

  it('provisiona a prefeitura nova igual à definição do shared', async () => {
    // Usa o banco já migrado do teste anterior.
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      const tenantId = await insertTenant(client, '0000143');
      const published = await publishedVersion(client, tenantId);

      const steps = await stepsOf(client, published);
      expect(steps.map((s) => s.key).toSorted()).toEqual(
        DEFAULT_WORKFLOW_DEFINITION.steps.map((s) => s.key).toSorted(),
      );
      expect(steps.find((s) => s.key === PENDING_UTILITY_STEP_KEY)).toEqual(PENDING_STEP);

      const transitions = await transitionsOf(client, published);
      const fromDb = transitions
        .map((t) =>
          JSON.stringify([
            t.from_key,
            t.key,
            t.to_key,
            t.label,
            t.trigger,
            t.allowed_actors,
            sortedKeys(t.requirements),
            t.visible_to_citizen,
            t.sort_order,
          ]),
        )
        .toSorted();
      const fromShared = DEFAULT_WORKFLOW_DEFINITION.transitions
        .map((t) =>
          JSON.stringify([
            t.fromStepKey,
            t.key,
            t.toStepKey,
            t.label,
            t.trigger,
            t.allowedActors,
            sortedKeys(t.requirements),
            t.visibleToCitizen,
            t.sortOrder,
          ]),
        )
        .toSorted();
      expect(fromDb).toEqual(fromShared);
    } finally {
      await client.end();
    }
  }, 30_000);
  it('soma a etapa ao fluxo aplicado do modelo Buraco na via, em Obras como o impedimento', async () => {
    folder ??= await migrationsUpTo(LAST_BEFORE_PENDING);
    await resetTestDatabase(url, folder);

    const client = new pg.Client({ connectionString: url });
    await client.connect();
    let buracoVersion: string;
    let worksId: string;
    try {
      const tenantId = await insertTenant(client, '0000145');
      worksId = (
        await client.query<{ id: string }>(
          `insert into departments (tenant_id, name) values ($1, 'Obras') returning id`,
          [tenantId],
        )
      ).rows[0]!.id;
      // Fluxo aplicado da versão 1 do modelo (0061): as etapas de base, com Obras no impedimento.
      const workflow = await client.query<{ id: string }>(
        `insert into workflows (tenant_id, name, is_default, source_template_version_id)
         select $1, 'Buraco na via', false, tv.id
         from workflow_template_versions tv
         join workflow_templates t on t.id = tv.template_id
         where t.name = 'Buraco na via' and tv.version_number = 1
         returning id`,
        [tenantId],
      );
      buracoVersion = (
        await client.query<{ id: string }>(
          `insert into workflow_versions (tenant_id, workflow_id, version_number, status)
           values ($1, $2, 1, 'draft') returning id`,
          [tenantId, workflow.rows[0]!.id],
        )
      ).rows[0]!.id;
      await client.query(
        `insert into workflow_steps
           (tenant_id, version_id, key, name, step_type, department_id, use_category_department,
            public_status, sla_days, is_initial, visible_to_citizen, position, sort_order)
         select s.tenant_id, $2, s.key, s.name, s.step_type,
            case when s.key = 'impedimento' then $3::uuid end,
            s.use_category_department and s.key <> 'impedimento',
            s.public_status, s.sla_days, s.is_initial, s.visible_to_citizen, s.position, s.sort_order
         from workflow_steps s
         join workflow_versions v on v.id = s.version_id
         join workflows w on w.id = v.workflow_id
         where s.tenant_id = $1 and w.is_default and v.status = 'published'`,
        [tenantId, buracoVersion, worksId],
      );
    } finally {
      await client.end();
    }

    await runMigrations(url);

    const after = new pg.Client({ connectionString: url });
    await after.connect();
    try {
      const pending = await after.query<{
        department_id: string | null;
        use_category_department: boolean;
      }>(
        `select department_id, use_category_department from workflow_steps
         where version_id = $1 and key = $2`,
        [buracoVersion, PENDING_UTILITY_STEP_KEY],
      );
      expect(pending.rows).toEqual([{ department_id: worksId, use_category_department: false }]);
      const transitions = await transitionsOf(after, buracoVersion);
      expect(
        transitions.filter(
          (t) => t.from_key === PENDING_UTILITY_STEP_KEY || t.to_key === PENDING_UTILITY_STEP_KEY,
        ),
      ).toHaveLength(6);
    } finally {
      await after.end();
    }
  }, 60_000);
});
