import type { TeamSummary } from '@alocidadao/shared';
import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import type { TeamActiveWork } from './team-errors';
import { teamActiveWorkKey } from './team-keys';

/**
 * Atividades em andamento da equipe, buscadas só quando a contagem da lista diz que há alguma: o
 * diálogo abre já como recusa em vez de oferecer uma confirmação que o servidor vai recusar (A49).
 * `blocked` só com a resposta em mãos; se a busca falhar, segue a confirmação, e o servidor ainda
 * recusa.
 */
export function useTeamActiveWork(team: TeamSummary | undefined) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const enabled = team !== undefined && team.active && team.openWorkOrderCount > 0;
  const query = useQuery({
    queryKey: teamActiveWorkKey(tenantId, team?.id ?? ''),
    queryFn: () => session.withAuth(() => api.panelTeamActiveWork(tenantId, team!.id)),
    enabled,
    staleTime: 0,
  });
  const blocked: TeamActiveWork | null =
    enabled && query.data && query.data.count > 0 ? query.data : null;
  return { blocked, checking: enabled && query.isPending };
}
