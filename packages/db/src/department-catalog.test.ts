import { randomInt, randomUUID } from 'node:crypto';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { and, eq, sql } from 'drizzle-orm';
import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createDatabase, withContext, type DbContext, type Transaction } from './client.js';
import { MIGRATIONS_FOLDER, runMigrations } from './migrator.js';
import {
  categories,
  departmentCatalog,
  departmentManagers,
  departments,
  memberships,
  teams,
  tenants,
  users,
} from './schema.js';
import { insertTestCategory } from './testing.js';
import { TEST_APP_URL, TEST_OWNER_URL } from './test/urls.js';
import { resetTestDatabase } from './testing.js';

// Catálogo de secretarias (#20, migração 0058): RLS, gatilhos de nome e ligação das secretarias
// que já existiam.

const owner = createDatabase(TEST_OWNER_URL);
const app = createDatabase(TEST_APP_URL);

let tenantA: string;
let tenantB: string;
let adminCtx: DbContext;
let supportCtx: DbContext;
let tenantAdminCtx: DbContext;
let managerCtx: DbContext;

/** Nome único no catálogo inteiro (os testes rodam em paralelo no mesmo banco). */
function uniqueName(label: string): string {
  return `${label} ${randomUUID().slice(0, 8)}`;
}

async function dbError(promise: Promise<unknown>): Promise<string> {
  try {
    await promise;
  } catch (error) {
    const cause = (error as { cause?: { message?: string } }).cause;
    return cause?.message ?? (error as Error).message;
  }
  throw new Error('Era esperado que o banco recusasse a operação');
}

async function createTenant(label: string): Promise<string> {
  const [tenant] = await owner.db
    .insert(tenants)
    .values({
      name: `Município Catálogo ${label}`,
      displayName: `Prefeitura Catálogo ${label}`,
      city: `Catálogo ${label}`,
      state: 'GO',
      ibgeCode: String(randomInt(5_300_000, 5_399_999)),
      status: 'active',
    })
    .returning();
  return tenant!.id;
}

async function phoneUser(name: string, platformRole?: 'admin' | 'support') {
  const [user] = await owner.db
    .insert(users)
    .values({ name, phone: `+55119${randomInt(10_000_000, 99_999_999)}`, platformRole })
    .returning();
  return user!.id;
}

async function insertDepartment(tenantId: string, name: string) {
  return withContext(owner.db, { tenantId }, async (tx) => {
    const [row] = await tx.insert(departments).values({ tenantId, name }).returning();
    return row!;
  });
}

async function catalogByName(name: string) {
  const [row] = await owner.db
    .select()
    .from(departmentCatalog)
    .where(eq(departmentCatalog.nameKey, sql`department_name_key(${name})`));
  return row;
}

beforeAll(async () => {
  tenantA = await createTenant('A');
  tenantB = await createTenant('B');
  const adminId = await phoneUser('Admin Catálogo', 'admin');
  const supportId = await phoneUser('Suporte Catálogo', 'support');
  const tenantAdminId = await phoneUser('Admin Prefeitura Catálogo');
  const managerId = await phoneUser('Gestor Catálogo');
  await withContext(owner.db, { tenantId: tenantA }, (tx) =>
    tx.insert(memberships).values([
      { tenantId: tenantA, userId: tenantAdminId, role: 'tenant_admin' },
      { tenantId: tenantA, userId: managerId, role: 'manager' },
    ]),
  );
  adminCtx = { tenantId: tenantA, userId: adminId, platformRole: 'admin' };
  supportCtx = { tenantId: tenantA, userId: supportId, platformRole: 'support' };
  tenantAdminCtx = { tenantId: tenantA, userId: tenantAdminId };
  managerCtx = { tenantId: tenantA, userId: managerId };
});

afterAll(async () => {
  await owner.pool.end();
  await app.pool.end();
});

describe('catálogo de secretarias: lista base e RLS', () => {
  it('traz a lista base de 30 secretarias', async () => {
    const base = await owner.db
      .select({ name: departmentCatalog.name })
      .from(departmentCatalog)
      .where(eq(departmentCatalog.origin, 'base'));
    expect(base).toHaveLength(30);
    expect(base.map((r) => r.name)).toEqual(
      expect.arrayContaining(['Obras', 'Meio Ambiente', 'Serviços Públicos', 'Parques e Jardins']),
    );
  });

  it('a equipe lê o catálogo; a prefeitura não', async () => {
    for (const ctx of [adminCtx, supportCtx]) {
      const rows = await withContext(app.db, ctx, (tx) => tx.select().from(departmentCatalog));
      expect(rows.length).toBeGreaterThanOrEqual(30);
    }
    for (const ctx of [tenantAdminCtx, managerCtx]) {
      const rows = await withContext(app.db, ctx, (tx) => tx.select().from(departmentCatalog));
      expect(rows).toEqual([]);
    }
  });

  it('só o Admin da plataforma cria e edita entradas; ninguém apaga', async () => {
    for (const ctx of [supportCtx, tenantAdminCtx, managerCtx]) {
      const message = await dbError(
        withContext(app.db, ctx, (tx) =>
          tx.insert(departmentCatalog).values({ name: uniqueName('Negada'), origin: 'created' }),
        ),
      );
      expect(message).toMatch(/row-level security/);
    }

    const name = uniqueName('Secretaria Inventada');
    const [created] = await withContext(app.db, adminCtx, (tx) =>
      tx.insert(departmentCatalog).values({ name, origin: 'created' }).returning(),
    );
    expect(created!.nameKey).toBe(name.toLowerCase());

    for (const ctx of [supportCtx, tenantAdminCtx, managerCtx]) {
      const renamed = await withContext(app.db, ctx, (tx) =>
        tx
          .update(departmentCatalog)
          .set({ name: uniqueName('Sem permissão') })
          .where(eq(departmentCatalog.id, created!.id))
          .returning(),
      );
      expect(renamed).toEqual([]);
    }
    const [unchanged] = await owner.db
      .select({ name: departmentCatalog.name })
      .from(departmentCatalog)
      .where(eq(departmentCatalog.id, created!.id));
    expect(unchanged!.name).toBe(name);

    const deleteMessage = await dbError(
      withContext(app.db, adminCtx, (tx) =>
        tx.delete(departmentCatalog).where(eq(departmentCatalog.id, created!.id)),
      ),
    );
    expect(deleteMessage).toMatch(/permission denied/);
  });

  it('a contagem de prefeituras por entrada é só para a equipe (para os demais, 0)', async () => {
    const name = uniqueName('Contada');
    const row = await insertDepartment(tenantA, name);
    const count = (ctx: DbContext) =>
      withContext(app.db, ctx, async (tx) => {
        const result = await tx.execute<{ n: number }>(
          sql`SELECT department_catalog_tenant_count(${row.catalogId}) AS n`,
        );
        return Number(result.rows[0]!.n);
      });
    expect(await count(adminCtx)).toBe(1);
    expect(await count(supportCtx)).toBe(1);
    expect(await count(tenantAdminCtx)).toBe(0);
    expect(await count(managerCtx)).toBe(0);
  });

  it('o nome é único sem diferenciar maiúsculas, acentos e espaços', async () => {
    const message = await dbError(
      withContext(app.db, adminCtx, (tx) =>
        tx.insert(departmentCatalog).values({ name: '  meio   AMBIENTE ', origin: 'created' }),
      ),
    );
    expect(message).toMatch(/department_catalog_name_key_key/);
  });

  it('a chave do nome é a mesma de departmentNameKey (packages/shared)', async () => {
    const result = await owner.pool.query<{ a: string; b: string; c: string }>(
      `select department_name_key(E'Ação\\tSocial') as a, department_name_key('Señal') as b,
              department_name_key(E'Obras\\u00a0Públicas') as c`,
    );
    expect(result.rows[0]).toEqual({ a: 'acao social', b: 'señal', c: 'obras\u00a0publicas' });
  });
});

describe('catálogo de secretarias: gatilhos', () => {
  it('secretaria regular sem catalog_id liga à entrada de mesmo nome e recebe o nome do catálogo', async () => {
    const row = await insertDepartment(tenantA, 'serviços  públicos');
    const entry = await catalogByName('Serviços Públicos');
    expect(row.catalogId).toBe(entry!.id);
    expect(row.name).toBe('Serviços Públicos');
  });

  it('nome que não existe no catálogo cria a entrada (origem created)', async () => {
    const name = uniqueName('Assuntos Fundiários');
    const row = await insertDepartment(tenantA, name);
    const entry = await catalogByName(name);
    expect(entry).toMatchObject({ id: row.catalogId, origin: 'created', name });
  });

  it('a central fica fora do catálogo', async () => {
    const central = await withContext(owner.db, { tenantId: tenantB }, async (tx) => {
      const [row] = await tx
        .insert(departments)
        .values({ tenantId: tenantB, name: 'Prefeitura', kind: 'central' })
        .returning();
      return row!;
    });
    expect(central.catalogId).toBeNull();
    expect(central.name).toBe('Prefeitura');
  });

  it('regular que vira central sai do catálogo', async () => {
    const tenantD = await createTenant('D');
    const row = await insertDepartment(tenantD, uniqueName('Gabinete do Prefeito'));
    const [after] = await withContext(owner.db, { tenantId: tenantD }, async (tx) => {
      await tx
        .update(departments)
        .set({ kind: 'regular' })
        .where(and(eq(departments.tenantId, tenantD), eq(departments.kind, 'central')));
      return tx
        .update(departments)
        .set({ kind: 'central' })
        .where(eq(departments.id, row.id))
        .returning();
    });
    expect(after).toMatchObject({ kind: 'central', catalogId: null });
  });

  it('ligar a uma entrada que não existe diz que a entrada não existe', async () => {
    const message = await dbError(
      withContext(owner.db, { tenantId: tenantB }, (tx) =>
        tx.insert(departments).values({ tenantId: tenantB, name: 'x', catalogId: randomUUID() }),
      ),
    );
    expect(message).toMatch(/catalog_entry_not_found/);
  });

  it('renomear a secretaria na prefeitura não tem efeito: vale o nome do catálogo', async () => {
    const row = await insertDepartment(tenantA, 'Cultura');
    const [after] = await withContext(app.db, adminCtx, (tx) =>
      tx
        .update(departments)
        .set({ name: 'Cultura e Arte' })
        .where(eq(departments.id, row.id))
        .returning(),
    );
    expect(after!.name).toBe('Cultura');
  });

  it('renomear no catálogo muda o nome em todas as prefeituras que usam a entrada', async () => {
    const name = uniqueName('Juventude');
    const inA = await insertDepartment(tenantA, name);
    const inB = await insertDepartment(tenantB, name);
    expect(inB.catalogId).toBe(inA.catalogId);

    const renamed = uniqueName('Juventude e Cidadania');
    await withContext(app.db, adminCtx, (tx) =>
      tx
        .update(departmentCatalog)
        .set({ name: renamed })
        .where(eq(departmentCatalog.id, inA.catalogId!)),
    );
    const rows = await owner.db
      .select({ name: departments.name })
      .from(departments)
      .where(eq(departments.catalogId, inA.catalogId!));
    expect(rows.map((r) => r.name)).toEqual([renamed, renamed]);
  });

  it('renomear no catálogo para o nome da central de uma prefeitura é recusado', async () => {
    const tenantC = await createTenant('C');
    const central = uniqueName('Gabinete');
    await withContext(owner.db, { tenantId: tenantC }, async (tx) => {
      const [existing] = await tx
        .select({ id: departments.id })
        .from(departments)
        .where(and(eq(departments.tenantId, tenantC), eq(departments.kind, 'central')));
      if (existing) {
        await tx.update(departments).set({ name: central }).where(eq(departments.id, existing.id));
      } else {
        await tx.insert(departments).values({ tenantId: tenantC, name: central, kind: 'central' });
      }
    });
    const linked = await insertDepartment(tenantC, uniqueName('Esportes'));
    const message = await dbError(
      withContext(app.db, adminCtx, (tx) =>
        tx
          .update(departmentCatalog)
          .set({ name: central })
          .where(eq(departmentCatalog.id, linked.catalogId!)),
      ),
    );
    expect(message).toMatch(/departments_tenant_id_name_unique/);
  });

  it('desativar uma entrada ligada em alguma prefeitura é recusado; desligada, pode', async () => {
    const row = await insertDepartment(tenantB, uniqueName('Pesca'));
    const deactivate = () =>
      withContext(app.db, adminCtx, (tx) =>
        tx
          .update(departmentCatalog)
          .set({ active: false })
          .where(eq(departmentCatalog.id, row.catalogId!)),
      );
    expect(await dbError(deactivate())).toMatch(/catalog_in_use/);

    await withContext(owner.db, { tenantId: tenantB }, (tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, row.id)),
    );
    await deactivate();
    const [entry] = await owner.db
      .select()
      .from(departmentCatalog)
      .where(eq(departmentCatalog.id, row.catalogId!));
    expect(entry!.active).toBe(false);

    // Religar (ou ligar em outra prefeitura) uma entrada desativada é recusado.
    const relink = await dbError(
      withContext(owner.db, { tenantId: tenantB }, (tx) =>
        tx.update(departments).set({ active: true }).where(eq(departments.id, row.id)),
      ),
    );
    expect(relink).toMatch(/catalog_entry_inactive/);
    const linkElsewhere = await dbError(
      withContext(owner.db, { tenantId: tenantA }, (tx) =>
        tx.insert(departments).values({ tenantId: tenantA, name: 'x', catalogId: row.catalogId }),
      ),
    );
    expect(linkElsewhere).toMatch(/catalog_entry_inactive/);
  });

  it('a mesma entrada não liga duas vezes na mesma prefeitura', async () => {
    await insertDepartment(tenantB, 'Turismo');
    const message = await dbError(insertDepartment(tenantB, 'TURISMO'));
    // O gatilho impõe o nome do catálogo ("Turismo"), então a recusa é a do nome repetido.
    expect(message).toMatch(/departments_tenant_id_name_unique/);
  });

  it('secretaria regular não fica sem catálogo: apagar o vínculo religa pelo nome', async () => {
    const row = await insertDepartment(tenantB, uniqueName('Defesa do Consumidor'));
    const [after] = await withContext(owner.db, { tenantId: tenantB }, (tx) =>
      tx.update(departments).set({ catalogId: null }).where(eq(departments.id, row.id)).returning(),
    );
    expect(after!.catalogId).toBe(row.catalogId);
  });

  it('secretaria desligada não recebe vínculo novo; o que já existe continua valendo', async () => {
    const row = await insertDepartment(tenantB, uniqueName('Desligável'));
    const other = await insertDepartment(tenantB, uniqueName('Ligada'));
    const userId = await phoneUser('Gestor Desligada');
    const inTenant = <T>(block: (tx: Transaction) => Promise<T>) =>
      withContext(owner.db, { tenantId: tenantB }, block);
    const category = await inTenant((tx) =>
      insertTestCategory(tx, { tenantId: tenantB, departmentId: row.id, name: uniqueName('Poda') }),
    );
    await inTenant((tx) =>
      tx.update(departments).set({ active: false }).where(eq(departments.id, row.id)),
    );

    const refusals = await Promise.all([
      dbError(
        inTenant((tx) =>
          insertTestCategory(tx, {
            tenantId: tenantB,
            departmentId: row.id,
            name: uniqueName('Entulho'),
          }),
        ),
      ),
      dbError(
        inTenant((tx) =>
          tx
            .insert(teams)
            .values({ tenantId: tenantB, departmentId: row.id, name: uniqueName('E') }),
        ),
      ),
      dbError(
        inTenant((tx) =>
          tx.insert(departmentManagers).values({ tenantId: tenantB, departmentId: row.id, userId }),
        ),
      ),
    ]);
    for (const message of refusals) expect(message).toMatch(/department_inactive/);

    // Desativar a categoria passa; reativá-la na secretaria desligada conta como vínculo novo.
    await inTenant((tx) =>
      tx.update(categories).set({ active: false }).where(eq(categories.id, category!.id)),
    );
    const reactivate = await dbError(
      inTenant((tx) =>
        tx.update(categories).set({ active: true }).where(eq(categories.id, category!.id)),
      ),
    );
    expect(reactivate).toMatch(/department_inactive/);

    // Editar a categoria sem trocar a secretaria passa; trocar para a desligada, não.
    await inTenant((tx) =>
      tx
        .update(categories)
        .set({ name: uniqueName('Poda') })
        .where(eq(categories.id, category!.id)),
    );
    await inTenant((tx) =>
      tx.update(categories).set({ departmentId: other.id }).where(eq(categories.id, category!.id)),
    );
    const moveBack = await dbError(
      inTenant((tx) =>
        tx.update(categories).set({ departmentId: row.id }).where(eq(categories.id, category!.id)),
      ),
    );
    expect(moveBack).toMatch(/department_inactive/);
  });
});

// ── Migração 0058 sobre dados de antes dela ──

const LAST_BEFORE_CATALOG = '0057_central_description_secretaria';
let folder: string | undefined;

function databaseUrl(name: string): string {
  const url = new URL(TEST_OWNER_URL);
  url.pathname = `/${name}`;
  return url.toString();
}

async function migrationsUpTo(lastTag: string): Promise<string> {
  const dir = await mkdtemp(join(tmpdir(), 'alocidadao-catalog-migrations-'));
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

describe('migração 0058: secretarias que já existiam', () => {
  it('liga pelo nome e pelos apelidos, trata variantes sem abortar e não troca nenhum id', async () => {
    const url = databaseUrl('alocidadao_catalog_migration_test');
    folder = await migrationsUpTo(LAST_BEFORE_CATALOG);
    await resetTestDatabase(url, folder);

    // [prefeitura, nome antes, ligada, nome esperado (= nome da entrada), origem da entrada]
    type Case = [0 | 1 | 2 | 3, string, boolean, string, 'base' | 'migration'];
    const cases: Case[] = [
      [0, 'Meio ambiente', true, 'Meio Ambiente', 'base'],
      [0, 'obras', true, 'Obras', 'base'],
      [0, 'Serviços', true, 'Serviços Públicos', 'base'],
      [0, 'Parque e jardins', false, 'Parques e Jardins', 'base'],
      [0, 'Secretaria do Prefeito', true, 'Secretaria do Prefeito', 'migration'],
      // Variante só por acento na mesma prefeitura.
      [0, 'Óbras', true, 'Óbras (2)', 'migration'],
      [1, 'Meio Ambiente', true, 'Meio Ambiente', 'base'],
      // A mesma secretaria inventada em outra prefeitura usa a mesma entrada.
      [1, 'Secretaria do Prefeito', true, 'Secretaria do Prefeito', 'migration'],
      [1, 'Obras', true, 'Obras', 'base'],
      // Variante em outra prefeitura reaproveita a entrada "(2)" criada pela primeira.
      [1, 'OBRAS', true, 'Óbras (2)', 'migration'],
      // Forma antiga mais velha que a forma do catálogo: a do catálogo fica com a entrada.
      [2, 'Saude', true, 'Saude (2)', 'migration'],
      [2, 'Saúde', true, 'Saúde', 'base'],
      [2, 'Serviços', true, 'Serviços (2)', 'migration'],
      [2, 'Serviços Públicos', true, 'Serviços Públicos', 'base'],
      // Três variantes numa prefeitura: "(2)" já usada por ela vira "(3)".
      [2, 'Obras', true, 'Obras', 'base'],
      [2, 'obras', true, 'Óbras (2)', 'migration'],
      [2, 'OBRAS', true, 'OBRAS (3)', 'migration'],
      // A central da prefeitura já tem o nome exato da entrada: a regular vira variante.
      [3, 'obras', true, 'Óbras (2)', 'migration'],
      // Antiga central rebaixada pela promoção: o nome da central não entra no catálogo.
      [3, 'Prefeitura', true, 'Prefeitura (antiga)', 'migration'],
    ];

    const ids: string[] = [];
    let firstId = '';
    const client = new pg.Client({ connectionString: url });
    await client.connect();
    try {
      await client.query('BEGIN');
      const tenantIds: string[] = [];
      for (const [label, ibge] of [
        ['Um', '5299981'],
        ['Dois', '5299982'],
        ['Três', '5299983'],
        ['Quatro', '5299984'],
      ] as const) {
        const tenant = await client.query<{ id: string }>(
          `insert into tenants (name, display_name, city, state, ibge_code, status)
           values ($1, $2, $3, 'GO', $4, 'active') returning id`,
          [`Município ${label}`, `Prefeitura ${label}`, label, ibge],
        );
        tenantIds.push(tenant.rows[0]!.id);
      }
      await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantIds[3]]);
      await client.query(
        `insert into departments (tenant_id, name, kind) values ($1, 'Obras', 'central')`,
        [tenantIds[3]],
      );
      // created_at crescente: a migração percorre na ordem de criação.
      for (const [index, [tenant, name, active]] of cases.entries()) {
        await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantIds[tenant]]);
        const inserted = await client.query<{ id: string }>(
          `insert into departments (tenant_id, name, active, description, created_at)
           values ($1, $2, $3, $4, now() + make_interval(secs => $5)) returning id`,
          [tenantIds[tenant], name, active, `descrição ${index}`, index],
        );
        ids.push(inserted.rows[0]!.id);
      }
      firstId = ids[0]!;
      // Uma categoria apontando para a secretaria, para provar que o vínculo continua.
      await client.query(`select set_config('app.tenant_id', $1, true)`, [tenantIds[0]]);
      await client.query(
        `insert into categories (tenant_id, department_id, name) values ($1, $2, 'Poda')`,
        [tenantIds[0], firstId],
      );
      await client.query('COMMIT');
    } finally {
      await client.end();
    }

    // Só até a 0058: a 0073 apaga as categorias antigas sem ocorrências.
    const upToCatalog = await migrationsUpTo('0058_department_catalog');
    try {
      await runMigrations(url, upToCatalog);
    } finally {
      await rm(upToCatalog, { recursive: true, force: true });
    }

    const after = new pg.Client({ connectionString: url });
    await after.connect();
    try {
      const result = await after.query<{
        id: string;
        name: string;
        active: boolean;
        description: string;
        catalog_name: string;
        origin: string;
      }>(
        `select d.id, d.name, d.active, d.description, c.name as catalog_name, c.origin
         from departments d join department_catalog c on c.id = d.catalog_id
         where d.kind = 'regular'`,
      );
      const byId = new Map(result.rows.map((r) => [r.id, r]));
      expect(byId.size).toBe(cases.length);

      for (const [index, [, before, active, name, origin]] of cases.entries()) {
        const now = byId.get(ids[index]!)!;
        expect({
          before,
          name: now.name,
          catalog: now.catalog_name,
          origin: now.origin,
          active: now.active,
          description: now.description,
        }).toEqual({
          before,
          name,
          catalog: name,
          origin,
          active,
          description: `descrição ${index}`,
        });
      }

      const shared = await after.query<{ n: number }>(
        `select count(*)::int as n from department_catalog where name = 'Secretaria do Prefeito'`,
      );
      expect(shared.rows[0]!.n).toBe(1);

      const category = await after.query<{ department_id: string }>(
        `select department_id from categories where name = 'Poda'`,
      );
      expect(category.rows[0]!.department_id).toBe(firstId);

      const orphans = await after.query<{ n: number }>(
        `select count(*)::int as n from departments where kind = 'regular' and catalog_id is null`,
      );
      expect(orphans.rows[0]!.n).toBe(0);
    } finally {
      await after.end();
    }
  });
});
