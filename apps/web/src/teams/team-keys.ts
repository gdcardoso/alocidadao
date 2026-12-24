export const teamsKey = (tenantId: string) => ['teams', tenantId] as const;
export const agentsKey = (tenantId: string, teamId: string) =>
  ['teams', tenantId, 'agents', teamId] as const;
/** Sob o prefixo de `teamsKey`: invalidar as equipes também recarrega o histórico. */
export const teamEventsKey = (tenantId: string, teamId: string) =>
  ['teams', tenantId, 'events', teamId] as const;
/** Sob o prefixo de `teamsKey`: desativar, mover ou atribuir recarrega a lista. */
export const teamActiveWorkKey = (tenantId: string, teamId: string) =>
  ['teams', tenantId, 'active-work', teamId] as const;
