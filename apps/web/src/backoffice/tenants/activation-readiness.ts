/** O que a prefeitura já tem para atender: ativar sem isso deixa relatos sem ninguém (J04). */
export interface ActivationReadiness {
  teamCount: number;
  activeAgentCount: number;
  activeCategoryCount: number;
}

/** O que ainda falta para atender relatos, na ordem em que se monta a prefeitura. */
export function missingForActivation(readiness: ActivationReadiness | undefined): string[] {
  if (!readiness) return [];
  return [
    readiness.activeCategoryCount === 0 ? 'atividade liberada' : null,
    readiness.teamCount === 0 ? 'equipe' : null,
    readiness.activeAgentCount === 0 ? 'agente ativo' : null,
  ].filter((item): item is string => item !== null);
}

/** Junta itens em português: "a, b e c" (ou "a, b nem c" numa frase negativa). */
export function joinPt(items: string[], last: 'e' | 'nem' = 'e'): string {
  return items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} ${last} ${items[items.length - 1]}`;
}
