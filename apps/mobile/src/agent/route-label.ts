import type { AgentRouteStopView } from './agent-view';

/** Linha acima do cartão da parada e o começo do texto lido: "Parada 2 · Próxima". */
export function routeStopLabel(stop: Pick<AgentRouteStopView, 'position' | 'isNext'>): string {
  return stop.isNext ? `Parada ${stop.position} · Próxima` : `Parada ${stop.position}`;
}

/** O mesmo, para o leitor de tela: vírgula em vez de "·" (o TalkBack pode ler "ponto"). */
export function routeStopSpoken(stop: Pick<AgentRouteStopView, 'position' | 'isNext'>): string {
  return stop.isNext ? `Parada ${stop.position}, próxima` : `Parada ${stop.position}`;
}
