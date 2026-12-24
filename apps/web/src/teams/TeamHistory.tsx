import { useQuery } from '@tanstack/react-query';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { teamEventText } from './team-event-text';
import { teamEventsKey } from './team-keys';
import styles from './Teams.module.css';

/** Histórico da equipe (#23): troca de secretaria, desativação e reativação. Some se vazio. */
export function TeamHistory({ teamId }: { teamId: string }) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const events = useQuery({
    queryKey: teamEventsKey(tenantId, teamId),
    queryFn: () => session.withAuth(() => api.panelTeamEvents(tenantId, teamId)),
  });
  const items = events.data?.items ?? [];
  if (events.isError) {
    return (
      <p className={styles.state} role="alert">
        Não foi possível carregar o histórico da equipe.
      </p>
    );
  }
  if (items.length === 0) return null;
  return (
    <section className={styles.history} aria-labelledby={`historico-${teamId}`}>
      <h3 id={`historico-${teamId}`} className={styles.historyTitle}>
        Histórico
      </h3>
      <ul className={styles.historyList}>
        {items.map((event) => (
          <li key={event.id}>{teamEventText(event)}</li>
        ))}
      </ul>
    </section>
  );
}
