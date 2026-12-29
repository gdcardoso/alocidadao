import { eq, sql } from 'drizzle-orm';
import pg from 'pg';
import type { Database, Transaction } from './client.js';
import { runMigrations } from './migrator.js';
import { activities, categories } from './schema.js';

/** Troca o nome do banco na URL de conexão. */
function withDatabase(url: string, database: string): string {
  const parsed = new URL(url);
  parsed.pathname = `/${database}`;
  return parsed.toString();
}

/** Aspas de identificador do Postgres. */
function quoteIdent(name: string): string {
  return `"${name.replaceAll('"', '""')}"`;
}

/**
 * Recria do zero o banco da URL (dono do banco) e aplica todas as migrações.
 * Cria o banco se ele não existir, conectando ao banco `postgres` do mesmo servidor.
 * A extensão PostGIS vem da migração 0000; o papel app_user é do cluster (init.sql).
 * `migrationsFolder` só muda nos testes que aplicam as migrações em etapas.
 */
export async function resetTestDatabase(
  ownerUrl: string,
  migrationsFolder?: string,
): Promise<void> {
  const database = decodeURIComponent(new URL(ownerUrl).pathname.slice(1));
  if (!database) throw new Error('A URL de conexão não informa o nome do banco');
  // Trava de segurança: esta função apaga o schema public, então só vale para bancos de teste.
  if (!database.endsWith('_test')) {
    throw new Error(
      `resetTestDatabase recusou o banco "${database}": só bancos cujo nome termina em "_test" podem ser recriados`,
    );
  }

  const admin = new pg.Client({ connectionString: withDatabase(ownerUrl, 'postgres') });
  await admin.connect();
  try {
    const found = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [database]);
    if (found.rowCount === 0) {
      const owner = decodeURIComponent(new URL(ownerUrl).username);
      await admin.query(`CREATE DATABASE ${quoteIdent(database)} OWNER ${quoteIdent(owner)}`);
    }
  } finally {
    await admin.end();
  }

  const client = new pg.Client({ connectionString: ownerUrl });
  await client.connect();
  try {
    await client.query('DROP SCHEMA IF EXISTS drizzle CASCADE');
    await client.query('DROP SCHEMA IF EXISTS public CASCADE');
    await client.query('CREATE SCHEMA public');
  } finally {
    await client.end();
  }
  await runMigrations(ownerUrl, migrationsFolder);
}

type CategoryInsert = typeof categories.$inferInsert;

/** Dados da categoria de teste: os da liberação, mais o nome e a aparência da atividade. */
export type TestCategoryValues = Omit<CategoryInsert, 'activityId'> & { activityId?: string };

/**
 * Libera uma atividade para a prefeitura nos testes (categories exige activity_id desde a 0074).
 * Sem `activityId`, acha a atividade pelo nome (a mesma chave de `name_key`) ou cria uma com o
 * nome, o ícone, a cor e o raio pedidos, como o gatilho da 0072 fazia (se a atividade já existe, o
 * ícone, a cor e o raio pedidos passam a valer nela). Nome, ícone, cor e raio da
 * categoria são sempre cópia da atividade. Use com o dono do banco (a RLS só deixa o Admin da
 * plataforma gravar).
 */
export async function insertTestCategory(
  db: Database | Transaction,
  values: TestCategoryValues,
): Promise<typeof categories.$inferSelect> {
  let activityId = values.activityId;
  if (!activityId) {
    const [found] = await db
      .select({ id: activities.id })
      .from(activities)
      .where(sql`${activities.nameKey} = department_name_key(${values.name})`);
    // A atividade de mesmo nome pode ter vindo de outro teste com outra aparência: a deste
    // pedido vale, senão o ícone da categoria dependeria da ordem em que os arquivos rodam.
    const looks = {
      ...(values.icon == null ? {} : { icon: values.icon }),
      ...(values.iconGroup === undefined ? {} : { iconGroup: values.iconGroup }),
      ...(values.clusterRadiusM === undefined ? {} : { clusterRadiusM: values.clusterRadiusM }),
    };
    if (found && Object.keys(looks).length > 0) {
      await db.update(activities).set(looks).where(eq(activities.id, found.id));
    }
    activityId =
      found?.id ??
      (
        await db
          .insert(activities)
          .values({
            name: values.name,
            icon: values.icon ?? 'circle-ellipsis',
            iconGroup: values.iconGroup ?? 'infrastructure',
            ...(values.clusterRadiusM === undefined
              ? {}
              : { clusterRadiusM: values.clusterRadiusM }),
          })
          .returning({ id: activities.id })
      )[0]!.id;
  }
  const [category] = await db
    .insert(categories)
    .values({ ...values, activityId })
    .returning();
  return category!;
}
