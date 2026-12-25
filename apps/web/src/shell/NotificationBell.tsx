import {
  CLOSED_OCCURRENCE_STATUSES,
  type OccurrenceStatus,
  type PanelNotification,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CircleSlash,
  ClipboardList,
  MessageSquareWarning,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../api';
import { formatElapsed } from '../format/elapsed';
import { useNow } from '../format/use-now';
import { useSession } from '../session/SessionProvider';
import styles from './NotificationBell.module.css';
import { panelNotificationsKey, usePanel } from './use-panel';
import { QUEUE_TABS } from './queue-tabs';

const NOTIFICATIONS_REFRESH_MS = 60_000;

/** Para onde o aviso leva: a fila da atividade ou a lista/gaveta da ocorrência. */
function destinationOf(item: PanelNotification): string {
  switch (item.kind) {
    case 'work_order_completed':
      return `/revisao?atividade=${item.workOrderId}`;
    case 'work_order_impeded':
      return `/impedimentos?atividade=${item.workOrderId}`;
    case 'occurrence_new':
      return `/triagem?ocorrencia=${item.occurrenceId}`;
    case 'request_contested':
    case 'request_cancelled':
      return `/solicitacoes?ocorrencia=${item.occurrenceId}`;
    case 'workflow_step_entered':
      return `/fila?ocorrencia=${item.occurrenceId}`;
    case 'utility_pending_reminder':
      return `/concessionaria?ocorrencia=${item.occurrenceId}`;
    // Registro de campo depois de a atividade mudar (#22): a gaveta da ocorrência mostra o registro.
    case 'field_report_received':
      return `/mapa?ocorrencia=${item.occurrenceId}`;
  }
}

/** O ícone da aba da fila para onde o aviso leva: o mesmo que a pessoa vê em Minha fila. */
function queueIcon(path: string): LucideIcon {
  const tab = QUEUE_TABS.find((item) => item.to === path);
  if (!tab) throw new Error(`Aba da fila sem ícone: ${path}`);
  return tab.icon;
}

/**
 * O tipo do aviso à vista. Os que levam a uma aba de Minha fila usam o ícone dela (Revisão,
 * Impedimentos, Concessionária...), para o aviso e a aba falarem a mesma língua; os outros usam
 * ícones que o painel não usa para mais nada.
 */
const KIND_ICONS: Record<PanelNotification['kind'], LucideIcon> = {
  occurrence_new: queueIcon('/triagem'),
  work_order_completed: queueIcon('/revisao'),
  work_order_impeded: queueIcon('/impedimentos'),
  utility_pending_reminder: queueIcon('/concessionaria'),
  workflow_step_entered: queueIcon('/fila'),
  request_contested: MessageSquareWarning,
  request_cancelled: CircleSlash,
  field_report_received: ClipboardList,
};

/** Ocorrência que já se encerrou: o aviso fica no histórico, mas não pede mais ação. */
const CLOSED_LABELS: Record<(typeof CLOSED_OCCURRENCE_STATUSES)[number], string> = {
  completed: 'Ocorrência já concluída',
  rejected: 'Ocorrência já recusada',
  cancelled: 'Ocorrência já cancelada',
  merged: 'Ocorrência já juntada a outra',
};

function isClosed(
  status: OccurrenceStatus | null | undefined,
): status is (typeof CLOSED_OCCURRENCE_STATUSES)[number] {
  return (CLOSED_OCCURRENCE_STATUSES as readonly string[]).includes(status ?? '');
}

/** Sino de avisos do painel: contador de não lidos e lista dos 30 mais recentes. */
export function NotificationBell() {
  const { tenantId, support } = usePanel();
  const { session } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const now = useNow();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // No modo suporte a API responde lista vazia; nem consulta.
  const query = useQuery({
    queryKey: panelNotificationsKey(tenantId),
    queryFn: () => session.withAuth(() => api.panelNotifications(tenantId)),
    enabled: !support,
    refetchInterval: NOTIFICATIONS_REFRESH_MS,
  });
  const refresh = () =>
    queryClient.invalidateQueries({ queryKey: panelNotificationsKey(tenantId) });
  const readOne = useMutation({
    mutationFn: (id: string) => session.withAuth(() => api.panelReadNotification(tenantId, id)),
    onSettled: refresh,
  });
  const readAll = useMutation({
    mutationFn: () => session.withAuth(() => api.panelReadAllNotifications(tenantId)),
    onSettled: refresh,
  });

  const closedId = useId();

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener('mousedown', onPointerDown);
    return () => document.removeEventListener('mousedown', onPointerDown);
  }, [open]);

  if (support) return null;

  const items = query.data?.items ?? [];
  const unread = query.data?.unreadCount ?? 0;

  function select(item: PanelNotification) {
    if (!item.readAt) readOne.mutate(item.id);
    setOpen(false);
    void navigate(destinationOf(item));
  }

  const pending = items.filter((item) => !isClosed(item.occurrenceStatus));
  const done = items.filter((item) => isClosed(item.occurrenceStatus));

  /** Por que o aviso está encerrado; nada quando o próprio texto já diz ("cancelado pelo cidadão"). */
  const closedLabel = (item: PanelNotification) => {
    if (!isClosed(item.occurrenceStatus)) return undefined;
    if (item.kind === 'request_cancelled' && item.occurrenceStatus === 'cancelled')
      return undefined;
    return CLOSED_LABELS[item.occurrenceStatus];
  };

  const renderItem = (item: PanelNotification) => {
    const Icon = KIND_ICONS[item.kind];
    const closed = isClosed(item.occurrenceStatus);
    const label = closedLabel(item);
    // Não lido pede atenção só enquanto a ocorrência ainda pede ação.
    const state = closed ? styles.closed : item.readAt ? '' : styles.unread;
    const isUnread = state === styles.unread;
    const time = formatElapsed(new Date(item.createdAt), now);
    // O leitor de tela ouve o estado primeiro e com pausas: "Não lido. Ocorrência 2026-000024:
    // chegou na triagem. Há 33 dias." (o fundo azul diz "não lido" a quem vê).
    const spoken = [isUnread ? 'Não lido' : undefined, item.text, time, label]
      .filter(Boolean)
      .join('. ');
    return (
      <li key={item.id}>
        <button
          type="button"
          className={`${styles.item} ${state}`}
          aria-label={`${spoken}.`}
          onClick={() => select(item)}
        >
          <Icon size={16} className={styles.icon} aria-hidden="true" />
          <span className={styles.body}>
            <span className={styles.text}>{item.text}</span>
            <span className={styles.time}>{[time, label].filter(Boolean).join(' · ')}</span>
          </span>
        </button>
      </li>
    );
  };

  return (
    <div
      ref={rootRef}
      className={styles.root}
      // O Tab que sai da lista fecha o sino, como o clique fora: aberta por cima da página, ela
      // escondia onde o foco foi parar. Sem destino (clique num canto da lista), fica aberta.
      onBlur={(event) => {
        const next = event.relatedTarget;
        if (open && next instanceof Node && !rootRef.current?.contains(next)) setOpen(false);
      }}
      onKeyDown={(event) => {
        if (open && event.key === 'Escape') {
          event.stopPropagation();
          setOpen(false);
          buttonRef.current?.focus();
        }
      }}
    >
      <button
        ref={buttonRef}
        type="button"
        className={styles.trigger}
        // O número também para o leitor de tela: "Avisos, 7 não lidos".
        aria-label={
          unread > 0 ? `Avisos, ${unread} ${unread === 1 ? 'não lido' : 'não lidos'}` : 'Avisos'
        }
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
      >
        <Bell size={20} aria-hidden="true" />
        {unread > 0 ? <span className={styles.count}>{unread > 99 ? '99+' : unread}</span> : null}
      </button>
      {open ? (
        <div className={styles.popover}>
          <div className={styles.header}>
            <h2 className={styles.title}>Avisos</h2>
            {unread > 0 ? (
              <button type="button" className={styles.markAll} onClick={() => readAll.mutate()}>
                Marcar todos como lidos
              </button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className={styles.empty}>Nenhum aviso por enquanto.</p>
          ) : (
            <>
              {pending.length > 0 ? (
                <ul className={styles.list} aria-label="Pedem ação">
                  {pending.map(renderItem)}
                </ul>
              ) : (
                // Só há encerradas: a frase diz que nenhum aviso espera (fala dos avisos, não da fila).
                <p className={styles.allClear}>Nenhum aviso pede ação.</p>
              )}
              {/* O que já se encerrou desce para o fim: o histórico fica, sem esconder o que
                  ainda pede ação. */}
              {done.length > 0 ? (
                <>
                  <h3 id={closedId} className={styles.groupTitle}>
                    Já encerradas
                  </h3>
                  <ul className={styles.list} aria-labelledby={closedId}>
                    {done.map(renderItem)}
                  </ul>
                </>
              ) : null}
            </>
          )}
        </div>
      ) : null}
    </div>
  );
}
