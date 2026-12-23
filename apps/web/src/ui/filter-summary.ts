import { NO_NEIGHBORHOOD } from '@alocidadao/shared';

export const NO_NEIGHBORHOOD_LABEL = 'Sem bairro';

/** Rótulo de um bairro escolhido no filtro ("Sem bairro" para as ocorrências sem bairro). */
export function neighborhoodLabel(value: string): string {
  return value === NO_NEIGHBORHOOD ? NO_NEIGHBORHOOD_LABEL : value;
}

/**
 * Resumo dos filtros ativos para o botão "Filtros (n)" recolhido no celular: os valores
 * escolhidos, na ordem dos filtros ("Com a equipe · Iluminação"). Sem filtro ativo, nada.
 */
export function filterSummary(
  values: readonly (string | null | false | undefined)[],
): string | undefined {
  const active = values.filter((value): value is string => Boolean(value));
  if (active.length === 0) return undefined;
  const text = active.join(' · ');
  return text.charAt(0).toUpperCase() + text.slice(1);
}
