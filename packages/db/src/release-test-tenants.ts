import { catalogNameKey } from '@alocidadao/shared';
import { sql } from 'drizzle-orm';
import { createDatabase, withContext } from './client.js';
import { releaseCatalog } from './release-catalog.js';

const DEFAULT_TENANTS = ['Buriti Alegre', 'Goiânia'];

const HELP = `Uso: pnpm db:release:test-tenants [cidade ...]

Libera todas as atividades do catálogo da planilha para as prefeituras de teste (RF-42).
Só para o ambiente local e o de homologação: em produção a liberação é manual, pelo backoffice.

  cidade    Cidade da prefeitura (padrão: ${DEFAULT_TENANTS.join(', ')}).
  --help    Mostra esta ajuda.

Cada atividade fica com a secretaria sugerida na planilha (ligada na prefeitura se ainda não
estiver), prazo de 7 dias e o workflow padrão. Pavimentação e Vias usa o workflow aplicado do
modelo "Buraco na via", quando a prefeitura o tiver publicado. Pode rodar quantas vezes quiser:
a atividade já liberada fica como está e a retirada é religada.

Conexão: DATABASE_OWNER_URL (dono do banco; padrão: o Postgres local do docker compose).`;

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log(HELP);
  process.exit(0);
}
const cities = args.length > 0 ? args : DEFAULT_TENANTS;

const url =
  process.env.DATABASE_OWNER_URL ?? 'postgres://alocidadao:alocidadao@localhost:5433/alocidadao';

const { db, pool } = createDatabase(url);
let failed = false;
try {
  for (const city of cities) {
    const found = await db.execute<{ id: string; display_name: string }>(sql`
      SELECT id, display_name FROM tenants
      WHERE department_name_key(city) = ${catalogNameKey(city)}
      ORDER BY created_at
    `);
    if (found.rows.length !== 1) {
      console.error(
        found.rows.length === 0
          ? `${city}: nenhuma prefeitura com essa cidade.`
          : `${city}: mais de uma prefeitura com essa cidade; nada foi liberado.`,
      );
      failed = true;
      continue;
    }
    const tenant = found.rows[0]!;
    const result = await withContext(db, { tenantId: tenant.id }, (tx) =>
      releaseCatalog(tx, tenant.id, { departments: { mode: 'suggested' } }),
    );
    console.log(
      `${tenant.display_name}: ${result.released} liberadas, ${result.reactivated} religadas, ` +
        `${result.unchanged} já estavam liberadas.` +
        (result.linkedDepartments.length > 0
          ? ` Secretarias ligadas: ${result.linkedDepartments.join(', ')}.`
          : ''),
    );
  }
} finally {
  await pool.end();
}
if (failed) process.exit(1);
