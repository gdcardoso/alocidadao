import type { RouteRow } from '@alocidadao/shared';
import { formatDayMonth } from '../format/date';
import { expiredText, lateBand } from '../ui/late-band';
import { LateText } from '../ui/LateText';

/**
 * Prazo do roteiro com o tom de atraso do resto do painel: em andamento e vencido, "venceu há N
 * dias" com o relógio âmbar (forte depois de uma semana); em dia ou encerrado, "até 27 dez".
 */
export function RouteDue({ route, now }: { route: Pick<RouteRow, 'dueAt' | 'closed'>; now: Date }) {
  const expired = route.closed ? null : expiredText(route.dueAt, now);
  if (!expired) return <>até {formatDayMonth(new Date(route.dueAt))}</>;
  return <LateText band={lateBand(new Date(route.dueAt), now)}>{expired}</LateText>;
}
