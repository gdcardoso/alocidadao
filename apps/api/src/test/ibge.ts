import type { Database } from '@alocidadao/db';
import { sql } from 'drizzle-orm';

/**
 * Código IBGE de teste, único no banco de teste inteiro. Sai de uma sequência, e não de um
 * sorteio: com centenas de prefeituras e municípios criados por execução, códigos sorteados
 * em 7 dígitos acabavam se repetindo e derrubando `tenants_ibge_code_unique`.
 * A faixa 7xxxxxx não existe no IBGE (o primeiro dígito é a região, de 1 a 5), então
 * também não colide com os municípios reais usados nos testes.
 */
export async function nextIbgeCode(db: Database): Promise<string> {
  await db.execute(
    sql`create sequence if not exists test_ibge_code_seq start 7000000 minvalue 7000000 maxvalue 7999999`,
  );
  const result = await db.execute<{ code: string }>(
    sql`select nextval('test_ibge_code_seq')::text as code`,
  );
  return result.rows[0]!.code;
}
