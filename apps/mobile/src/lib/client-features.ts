import { CLIENT_FEATURES_HEADER, type ClientFeature } from '@alocidadao/shared';

// O que este app sabe mostrar além do contrato antigo, sem nada nativo (testável em Node).

/**
 * Lista explícita, e não a do shared: uma capacidade nova lá (para outro cliente) não deve ser
 * anunciada por este app antes de ele saber mostrá-la. A API rebaixa o resto para quem não
 * anuncia, como os apps instalados antes desta versão.
 */
export const APP_CLIENT_FEATURES = [
  // #14: "Pendente (concessionária)".
  'pending-utility',
] as const satisfies readonly ClientFeature[];

/** O mesmo anúncio fora do cliente da API (envio da fila offline). */
export function clientFeatureHeaders(): Record<string, string> {
  return { [CLIENT_FEATURES_HEADER]: APP_CLIENT_FEATURES.join(',') };
}
