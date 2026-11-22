import type { SimilarOccurrence } from '@alocidadao/shared';

// Aviso de solicitação parecida no iOS: a Nova oferece a parecida, a folha (rota própria) mostra
// e devolve a escolha quando a Nova volta ao foco (mesmo padrão do adjust-channel).

let offered: SimilarOccurrence | null = null;
/** `true`: entrar nesta; `false`: é outro problema; `null`: fechou sem escolher. */
let answer: boolean | null | undefined;

export function offerSimilar(similar: SimilarOccurrence): void {
  offered = similar;
  answer = undefined;
}

/** A parecida oferecida, para a folha mostrar. */
export function offeredSimilar(): SimilarOccurrence | null {
  return offered;
}

export function answerSimilar(support: boolean | null): void {
  answer = support;
}

/**
 * Entrega a escolha uma única vez, com a parecida a que ela se refere. `undefined` quando não
 * há folha aberta; `support: null` quando ela fechou sem escolha (arrastando).
 */
export function takeSimilarAnswer():
  { similar: SimilarOccurrence; support: boolean | null } | undefined {
  if (offered === null) return undefined;
  const result = { similar: offered, support: answer ?? null };
  offered = null;
  answer = undefined;
  return result;
}
