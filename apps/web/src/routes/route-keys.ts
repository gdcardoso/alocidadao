/** Chaves do React Query dos roteiros (lista por estado e detalhe), todas sob `['routes', tenant]`. */
export const routesKey = (tenantId: string, state: 'open' | 'closed') =>
  ['routes', tenantId, state] as const;

export const routeKey = (tenantId: string, routeId: string) =>
  ['routes', tenantId, routeId] as const;
