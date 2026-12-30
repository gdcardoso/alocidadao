import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useLocation, useNavigate, useParams } from 'react-router';
import type { OccurrenceDetail } from '@alocidadao/shared';
import { api } from '../api';
import { NETWORK_ERROR_MESSAGE } from '../auth/login-errors';
import listStyles from '../lists/Lists.module.css';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import { LoadError } from '../ui/LoadError';
import { TopBar } from '../ui/TopBar';
import { AssignDialog } from './AssignDialog';
import { rememberReturnRow, type OccurrencePageState } from './occurrence-page';
import styles from './OccurrencePage.module.css';
import { PointPanel } from './PointPanel';
import { occurrenceKey } from './use-occurrence-actions';

/** Protocolo no endereço: letras, números e hífen ("2026-000038", "GO-2026-000123"). */
const PROTOCOL = /^[A-Z0-9-]{4,32}$/i;

/** Para onde vai o Voltar de quem chegou pelo link (sem lista de origem). */
const FALLBACK_LIST = '/solicitacoes';

/**
 * Tela cheia da ocorrência (#47): o detalhe que na gaveta ficava espremido ao lado da lista, com
 * endereço próprio pelo protocolo para mandar o link. Da lista, a ocorrência vem no estado da
 * navegação; pelo link, o protocolo é procurado na busca do painel.
 */
export function OccurrencePage() {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const navigate = useNavigate();
  const location = useLocation();
  const state = (location.state ?? {}) as OccurrencePageState;
  const raw = useParams().protocol ?? '';
  const protocol = PROTOCOL.test(raw) ? raw : null;
  const [assignTarget, setAssignTarget] = useState<OccurrenceDetail | null>(null);

  const lookup = useQuery({
    queryKey: ['occurrence-by-protocol', tenantId, protocol],
    queryFn: () => session.withAuth(() => api.panelSearch(tenantId, protocol!)),
    enabled: protocol !== null && !state.occurrenceId,
    select: (data) => data.items.find((item) => item.protocol === protocol)?.occurrenceId ?? null,
  });
  const occurrenceId = state.occurrenceId ?? lookup.data ?? null;

  // O mesmo cache do painel: o título sai do detalhe que o painel carrega.
  const detail = useQuery({
    queryKey: occurrenceKey(occurrenceId ?? ''),
    queryFn: () => session.withAuth(() => api.panelOccurrence(tenantId, occurrenceId!)),
    enabled: occurrenceId !== null,
  }).data;

  function back() {
    if (occurrenceId) rememberReturnRow(occurrenceId);
    // Da lista, o histórico volta para ela como estava (filtros, página); pelo link, a lista geral.
    if (state.from) void navigate(-1);
    else void navigate(FALLBACK_LIST);
  }

  const notFound = protocol === null || (lookup.isSuccess && lookup.data === null);

  return (
    <div className={listStyles.page}>
      <TopBar
        title={detail?.category.name ?? (protocol ? `Relato ${protocol}` : 'Relato')}
        subtitle={
          detail
            ? [protocol ? `Protocolo ${protocol}` : null, detail.address]
                .filter(Boolean)
                .join(' · ')
            : undefined
        }
        onBack={back}
      />
      <div className={listStyles.area}>
        <div className={`${listStyles.content} ${styles.content}`}>
          {notFound ? (
            <div className={listStyles.emptyResult}>
              <p className={listStyles.state}>
                Relato não encontrado. Confira o protocolo; ele também pode ser de outra secretaria.
              </p>
              <Button variant="secondary" size="sm" onClick={back}>
                Voltar para os relatos
              </Button>
            </div>
          ) : null}
          {lookup.error ? (
            <LoadError message={NETWORK_ERROR_MESSAGE} onRetry={() => void lookup.refetch()} />
          ) : null}
          {occurrenceId ? (
            <PointPanel
              key={`${tenantId}:${occurrenceId}`}
              layout="page"
              occurrenceId={occurrenceId}
              onClose={back}
              onAssign={setAssignTarget}
              onChanged={(result) => {
                // Juntada a outra: os relatos (e este protocolo) agora estão na que ficou.
                if (result.kind === 'merge' && result.survivorId !== occurrenceId) {
                  const next: OccurrencePageState = { ...state, occurrenceId: result.survivorId };
                  void navigate(location.pathname, { replace: true, state: next });
                }
              }}
            />
          ) : null}
        </div>
      </div>
      {assignTarget ? (
        <AssignDialog
          occurrence={assignTarget}
          onClose={() => setAssignTarget(null)}
          onAssigned={() => setAssignTarget(null)}
        />
      ) : null}
    </div>
  );
}
