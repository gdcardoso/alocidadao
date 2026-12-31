import { findMergeSuggestions, type Transaction } from '@alocidadao/db';

/** Código da recusa quando há relato parecido sem decisão (#50). */
export const MERGE_SUGGESTION_PENDING = 'merge_suggestion_pending';

/**
 * Há sugestão de junção sem decisão (#50)? A mesma regra do bloco "relato parecido" da tela
 * (`findMergeSuggestions`): mesma categoria, no raio, agrupável, com relato e sem "É outro
 * problema". Roda na transação de quem chama, depois da trava da ocorrência.
 *
 * Uma parecida criada no mesmo instante, por outra transação ainda não confirmada, pode escapar.
 * Aceito: a nova vê esta como sugestão (em atendimento e concessionária são agrupáveis), e o
 * bloqueio vale na triagem dela.
 */
export async function hasPendingMergeSuggestion(
  tx: Transaction,
  occurrenceId: string,
): Promise<boolean> {
  const [first] = await findMergeSuggestions(tx, { occurrenceId, limit: 1 });
  return first !== undefined;
}
