import type { OccurrenceStatus, PanelNotification } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CircleSlash,
  ClipboardList,
  MessageSquareWarning,
  type LucideIcon,
} from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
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
const CLOSED_LABELS: Partial<Record<OccurrenceStatus, string>> = {
  completed: 'Ocorrência já concluída',
  rejected: 'Ocorrência já recusada',
  cancelled: 'Ocorrência já cancelada',
  merged: 'Ocorrência já juntada a outra',
};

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

  return (
    <div
      ref={rootRef}
      className={styles.root}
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
        aria-label="Avisos"
        aria-haspopup="true"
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
            <ul className={styles.list}>
              {items.map((item) => {
                const Icon = KIND_ICONS[item.kind];
                const closed = item.occurrenceStatus
                  ? CLOSED_LABELS[item.occurrenceStatus]
                  : undefined;
                // Não lido pede atenção só enquanto a ocorrência ainda pede ação.
                const state = closed ? styles.closed : item.readAt ? '' : styles.unread;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={`${styles.item} ${state}`}
                      onClick={() => select(item)}
                    >
                      <Icon size={16} className={styles.icon} aria-hidden="true" />
                      <span className={styles.body}>
                        <span className={styles.text}>{item.text}</span>
                        <span className={styles.time}>
                          {[formatElapsed(new Date(item.createdAt), now), closed]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      ) : null}
    </div>
  );
}
