import {
  WORK_ORDER_STATUS_LABELS,
  WORK_ORDER_TRANSITIONS,
  GOOGLE_MAPS_LEG_SIZE,
  distanceMeters,
  googleMapsLegs,
  wazeUrl,
  type AgentWorkOrderCard,
  type GeoPoint,
  type IconGroup,
  type WorkOrderStatus,
} from '@alocidadao/shared';
import type { OutboxItem, WorkOrderAction, WorkOrderActionPayload } from '../offline/outbox';
import { formatAgoPrecise, formatDistance } from '../ui/format';
import type { ColorToken } from '../ui/theme';

// Modelo da lista do agente (A1), puro: cartões do cache + fila + atividades já abertas.

export interface AgentBadge {
  label: string;
  tone: { bg: ColorToken; fg: ColorToken };
}

export interface AgentCardView {
  id: string;
  tenantId: string;
  categoryName: string;
  categoryIcon: string | null;
  categoryGroup: IconGroup;
  /** Problema do relato mais antigo, embaixo da atividade; `null` sem ele (ou em cache antigo). */
  problemName: string | null;
  address: string | null;
  /** `'350 m'` ou `'1,2 km'`; `null` sem a posição do aparelho. */
  distance: string | null;
  badge: AgentBadge;
  isNew: boolean;
  /** Retorno de contestação do cidadão (M03): selo "Retorno" ao lado do tipo. */
  contested: boolean;
  /** `'1 relato'` ou `'6 relatos'`. */
  reportsLabel: string;
  /** `'Chegou há 10 min'`, `'Iniciada agora'`, `'Aguardando envio'`… */
  timeLabel: string;
  location: GeoPoint;
  /** Status mostrado (o da fila, quando há envio dela à frente do servidor). */
  status: WorkOrderStatus;
  /** Há um envio desta atividade esperando na fila. */
  queued: boolean;
  /** Equipe da atividade, só quando a lista tem mais de uma (com uma, ela está no cabeçalho). */
  teamName: string | null;
  /** "Ainda não disponível sem internet": falta o detalhe ou alguma foto no aparelho (#22). */
  offlineNote: string | null;
}

/**
 * Botão do aviso. `remove` e `dismiss` tiram o item da fila e as fotos dele (`removeOutboxItem`);
 * `retry` põe a falha recuperável de volta na fila (`retryOutboxItem`).
 */
export type AgentNoticeAction =
  | { kind: 'retry'; label: 'Tentar de novo' }
  | { kind: 'remove'; label: 'Remover envio' }
  | { kind: 'dismiss'; label: 'Ok, entendi' };

/**
 * Envio do agente que o servidor não aplicou: aviso no topo da A1 e no detalhe. `delivered`: a
 * atividade mudou, mas o que o agente registrou chegou ao gestor (aviso informativo, não erro).
 */
export interface AgentQueueNotice {
  /** Id do item na fila. */
  itemId: string;
  /**
   * Outros envios da mesma atividade que este aviso resume e que saem junto com ele (o "Iniciar"
   * recusado quando o "Concluir" virou registro de campo).
   */
  alsoClears: string[];
  workOrderId: string;
  /** Com a atividade (`{Categoria} · {endereço}: …`), para a lista. */
  text: string;
  /** Sem a atividade, para o detalhe (que já mostra qual é). */
  shortText: string;
  tone: 'delivered' | 'problem';
  actions: AgentNoticeAction[];
}

export interface AgentListInput {
  cards: readonly AgentWorkOrderCard[];
  queue: readonly OutboxItem[];
  /** Chaves `seenKey` das atividades abertas neste aparelho. */
  seen: ReadonlySet<string>;
  /** Posição do aparelho; `null` sem localização. */
  here: GeoPoint | null;
  now: Date;
  /** Atividades prontas para abrir sem internet; ausente, nenhuma leva o aviso. */
  ready?: ReadonlySet<string>;
}

/** Parada do roteiro na lista: o cartão, a posição e se é a próxima a fazer. */
export interface AgentRouteStopView extends AgentCardView {
  position: number;
  isNext: boolean;
}

/** Trecho do trajeto no Google Maps (até 10 paradas pendentes cada). */
export interface AgentRouteLeg {
  label: string;
  url: string;
}

/** Bloco do roteiro (#13) na lista do agente. */
export interface AgentRouteView {
  id: string;
  name: string;
  /** `'3 de 7 feitas'`. */
  progress: string;
  stops: AgentRouteStopView[];
  /** Trajeto das pendentes, na ordem; vazio sem pendente. */
  legs: AgentRouteLeg[];
  /** Waze até a próxima parada; `null` sem pendente. */
  wazeUrl: string | null;
}

/** Item da lista: um bloco de roteiro ou uma atividade avulsa. */
export type AgentListEntry =
  | { kind: 'route'; key: string; route: AgentRouteView }
  | { kind: 'card'; key: string; view: AgentCardView };

export interface AgentList {
  summary: string;
  /** Todas as atividades (o mapa mostra todas). */
  items: AgentCardView[];
  /** A lista: os roteiros primeiro, em blocos na ordem das paradas, e depois as avulsas. */
  entries: AgentListEntry[];
  notices: AgentQueueNotice[];
}

/** Chave de "aberta": reagendar muda `assignedAt` e a atividade volta a ser nova. */
export const seenKey = (card: Pick<AgentWorkOrderCard, 'id' | 'assignedAt'>) =>
  `${card.id}:${card.assignedAt}`;

/** Statuses que pedem ação do agente; os outros são só de leitura. */
const ACTIONABLE: readonly WorkOrderStatus[] = ['assigned', 'in_execution', 'rework_requested'];

const ACTION_RESULT: Record<WorkOrderAction, WorkOrderStatus> = {
  start: 'in_execution',
  complete: 'awaiting_review',
  report_impediment: 'impeded',
};

const BADGE_TONES: Record<WorkOrderStatus, AgentBadge['tone']> = {
  assigned: { bg: 'border', fg: 'textSecondary' },
  in_execution: { bg: 'primarySoft', fg: 'primary' },
  rework_requested: { bg: 'warningSoft', fg: 'warning' },
  awaiting_review: { bg: 'successSoft', fg: 'success' },
  impeded: { bg: 'dangerSoft', fg: 'danger' },
  completed: { bg: 'border', fg: 'textSecondary' },
  cancelled: { bg: 'border', fg: 'textSecondary' },
};

const WAITING_SEND = 'Aguardando envio';
const QUEUED_STATUSES: readonly OutboxItem['status'][] = ['pending', 'sending'];
const NOT_APPLIED_STATUSES: readonly OutboxItem['status'][] = ['conflict', 'failed', 'rejected'];

export const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export type ActionItem = OutboxItem & { payload: WorkOrderActionPayload };

/** Ações do agente na fila, da mais antiga para a mais nova. */
export function agentItems(queue: readonly OutboxItem[]): ActionItem[] {
  return (
    queue
      .filter((item): item is ActionItem => item.kind === 'work_order_action')
      // O Hermes não tem `toSorted`; o filter já é uma cópia.
      // oxlint-disable-next-line unicorn/no-array-sort
      .sort((a, b) => a.createdAt - b.createdAt)
  );
}

/** Status e hora da última mudança, contando a fila. */
export interface Effective {
  status: WorkOrderStatus;
  changedAt: string;
  queued: boolean;
}

/**
 * Envio na fila (pendente ou enviando) vale sobre o servidor. Envio já feito (`done`) só cobre
 * o intervalo até a próxima lista da prefeitura, que tira o item da fila: vale enquanto a
 * atividade está num status de onde a ação parte. Não se compara a hora do aparelho com a do
 * servidor (os relógios podem divergir).
 */
export function effectiveStatus(card: AgentWorkOrderCard, items: readonly ActionItem[]): Effective {
  let result: Effective = {
    status: card.status,
    changedAt: card.statusChangedAt,
    queued: false,
  };
  for (const item of items) {
    const { action, occurredAt } = item.payload;
    if (QUEUED_STATUSES.includes(item.status)) {
      result = { status: ACTION_RESULT[action], changedAt: occurredAt, queued: true };
    } else if (
      item.status === 'done' &&
      !result.queued &&
      (WORK_ORDER_TRANSITIONS[action].from as readonly WorkOrderStatus[]).includes(result.status)
    ) {
      result = { status: ACTION_RESULT[action], changedAt: occurredAt, queued: false };
    }
  }
  return result;
}

function timeLabel(card: AgentWorkOrderCard, effective: Effective, isNew: boolean, now: Date) {
  if (effective.queued) return WAITING_SEND;
  const since = (at: string) => formatAgoPrecise(at, now);
  switch (effective.status) {
    case 'assigned':
      return `${isNew ? 'Chegou' : 'Atribuída'} ${since(card.assignedAt)}`;
    case 'in_execution':
      return `Iniciada ${since(effective.changedAt)}`;
    case 'rework_requested':
      return `Devolvido ${since(effective.changedAt)}`;
    default:
      return `Enviada ${since(effective.changedAt)}`;
  }
}

interface Row {
  view: AgentCardView;
  card: AgentWorkOrderCard;
  meters: number | null;
  changedAt: number;
}

/** Prazo mais cedo primeiro (sem prazo no fim); empate: atribuída há mais tempo. */
function byDueDate(a: Row, b: Row): number {
  const dueA = a.card.dueAt === null ? Infinity : Date.parse(a.card.dueAt);
  const dueB = b.card.dueAt === null ? Infinity : Date.parse(b.card.dueAt);
  if (dueA !== dueB) return dueA < dueB ? -1 : 1;
  return Date.parse(a.card.assignedAt) - Date.parse(b.card.assignedAt);
}

function byDistance(a: Row, b: Row): number {
  const diff = (a.meters ?? 0) - (b.meters ?? 0);
  return diff !== 0 ? diff : Date.parse(a.card.assignedAt) - Date.parse(b.card.assignedAt);
}

const RETRY: AgentNoticeAction = { kind: 'retry', label: 'Tentar de novo' };
const REMOVE: AgentNoticeAction = { kind: 'remove', label: 'Remover envio' };
const DISMISS: AgentNoticeAction = { kind: 'dismiss', label: 'Ok, entendi' };

/** Envios que o servidor não aplicou (conflito, falha ou recusa). */
export const notApplied = (item: OutboxItem) => NOT_APPLIED_STATUSES.includes(item.status);

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/**
 * Avisos dos envios não aplicados. Quando a atividade mudou e o registro chegou ao gestor, os
 * outros conflitos da mesma atividade (o "Iniciar" feito sem internet antes do "Concluir") não
 * viram um segundo aviso dizendo o contrário: saem junto com o "Ok, entendi" do registro.
 */
export function agentNotices(
  items: readonly ActionItem[],
  workOrderOf: (
    workOrderId: string,
  ) => Pick<AgentWorkOrderCard, 'categoryName' | 'address'> | undefined,
): AgentQueueNotice[] {
  const pending = items.filter(notApplied);
  const delivered = new Map<string, AgentQueueNotice>();
  for (const item of pending) {
    if (item.status !== 'conflict' || !item.fieldReportId) continue;
    if (delivered.has(item.payload.workOrderId)) continue;
    delivered.set(
      item.payload.workOrderId,
      queueNotice(workOrderOf(item.payload.workOrderId), item),
    );
  }
  const notices: AgentQueueNotice[] = [];
  for (const item of pending) {
    const summary = delivered.get(item.payload.workOrderId);
    if (summary?.itemId === item.id) {
      notices.push(summary);
    } else if (summary && item.status === 'conflict') {
      summary.alsoClears.push(item.id);
    } else {
      notices.push(queueNotice(workOrderOf(item.payload.workOrderId), item));
    }
  }
  return notices;
}

/**
 * Aviso do envio que o servidor não aplicou. Conflito com registro de campo (#22): o trabalho
 * chegou ao gestor, basta o agente saber. Falha recuperável: "Tentar de novo". Conflito sem
 * registro (servidor antigo), recusa e falha definitiva: refazer, se ainda fizer sentido.
 * `{Categoria} · {endereço}` vem do cache ou do que o item guardou.
 */
export function queueNotice(
  workOrder: Pick<AgentWorkOrderCard, 'categoryName' | 'address'> | undefined,
  item: ActionItem,
): AgentQueueNotice {
  const { payload } = item;
  const categoryName = workOrder?.categoryName ?? payload.display?.categoryName ?? 'Atividade';
  const address = workOrder ? workOrder.address : (payload.display?.address ?? null);
  const place = address ? `${categoryName} · ${address}` : categoryName;

  let body: string;
  let tone: AgentQueueNotice['tone'] = 'problem';
  let actions: AgentNoticeAction[];
  if (item.status === 'conflict' && item.fieldReportId) {
    body = 'esta atividade mudou antes do envio. O que você registrou foi entregue ao gestor.';
    tone = 'delivered';
    actions = [DISMISS];
  } else if (item.status === 'failed' && item.retryable) {
    body = 'não foi possível enviar. Tente de novo.';
    actions = [RETRY, REMOVE];
  } else if (item.status === 'failed') {
    body = 'não foi possível enviar. Remova o envio e faça de novo.';
    actions = [REMOVE];
  } else {
    body = 'o gestor mudou esta atividade e seu envio não foi aplicado.';
    actions = [REMOVE];
  }
  return {
    itemId: item.id,
    alsoClears: [],
    workOrderId: payload.workOrderId,
    text: `${place}: ${body}`,
    shortText: capitalize(body),
    tone,
    actions,
  };
}

/** A mesma equipe: nome dentro da prefeitura (o agente pode estar em várias, de uma ou mais). */
const teamKey = (card: AgentWorkOrderCard) => `${card.tenantId}:${card.teamName}`;

const NOT_OFFLINE_READY = 'Ainda não disponível sem internet';

/**
 * Lista da A1: primeiro as que pedem ação (pela distância; sem posição, pelo prazo), depois as
 * só de leitura (a mudança mais recente primeiro). Envios do agente que o servidor não aplicou
 * (conflito, falha ou recusa) viram avisos.
 */
export function toAgentList({ cards, queue, seen, here, now, ready }: AgentListInput): AgentList {
  const items = agentItems(queue);
  const byWorkOrder = new Map<string, ActionItem[]>();
  for (const item of items) {
    const list = byWorkOrder.get(item.payload.workOrderId) ?? [];
    list.push(item);
    byWorkOrder.set(item.payload.workOrderId, list);
  }

  const manyTeams = new Set(cards.map(teamKey)).size > 1;
  const rows = cards.map((card): Row => {
    const effective = effectiveStatus(card, byWorkOrder.get(card.id) ?? []);
    const isNew = effective.status === 'assigned' && !seen.has(seenKey(card));
    const meters = here ? distanceMeters(here, card.location) : null;
    return {
      card,
      meters,
      changedAt: Date.parse(effective.changedAt),
      view: {
        id: card.id,
        tenantId: card.tenantId,
        categoryName: card.categoryName,
        categoryIcon: card.categoryIcon,
        categoryGroup: card.categoryGroup,
        problemName: card.problemName ?? null,
        address: card.address,
        distance: meters === null ? null : formatDistance(meters),
        badge: {
          label: WORK_ORDER_STATUS_LABELS[effective.status],
          tone: BADGE_TONES[effective.status],
        },
        isNew,
        contested: card.contested ?? false,
        reportsLabel: plural(card.reportCount, 'relato', 'relatos'),
        timeLabel: timeLabel(card, effective, isNew, now),
        location: card.location,
        status: effective.status,
        queued: effective.queued,
        teamName: manyTeams ? card.teamName : null,
        offlineNote: ready && !ready.has(card.id) ? NOT_OFFLINE_READY : null,
      },
    };
  });

  const actionable = rows.filter((row) => ACTIONABLE.includes(row.view.status));
  const readOnly = rows.filter((row) => !ACTIONABLE.includes(row.view.status));
  // oxlint-disable-next-line unicorn/no-array-sort -- filter já é uma cópia (Hermes sem toSorted)
  actionable.sort(here ? byDistance : byDueDate);
  // oxlint-disable-next-line unicorn/no-array-sort -- idem
  readOnly.sort((a, b) => b.changedAt - a.changedAt);

  const cardById = new Map(cards.map((card) => [card.id, card]));
  const notices = agentNotices(items, (id) => cardById.get(id));
  const ordered = [...actionable, ...readOnly];
  const routes = routeBlocks(ordered);
  const inRoute = new Set(routes.flatMap((route) => route.stops.map((stop) => stop.id)));

  return {
    summary: `${plural(cards.length, 'atividade', 'atividades')} · ordenadas ${
      here ? 'pela distância' : 'pelo prazo'
    }`,
    items: ordered.map((row) => row.view),
    entries: [
      ...routes.map((route) => ({ kind: 'route' as const, key: `route:${route.id}`, route })),
      ...ordered
        .filter((row) => !inRoute.has(row.card.id))
        .map((row) => ({ kind: 'card' as const, key: row.card.id, view: row.view })),
    ],
    notices,
  };
}

/**
 * Blocos dos roteiros (#13): as paradas em ordem de posição; a próxima é a primeira que pede ação
 * na ordem do gestor (pula as feitas e as impedidas; iniciar outra fora da ordem não move o
 * destaque, que segue a ordem combinada). O andamento conta as feitas que o agente não vê mais
 * (concluídas) pelo total do servidor. Cartão sem `route` (servidor antigo) fica avulso.
 */
type RouteRow = Row & { route: NonNullable<AgentWorkOrderCard['route']> };

function routeBlocks(rows: readonly Row[]): AgentRouteView[] {
  const groups = new Map<string, RouteRow[]>();
  for (const row of rows) {
    const route = row.card.route;
    if (!route) continue;
    groups.set(route.id, [...(groups.get(route.id) ?? []), { ...row, route }]);
  }
  return [...groups.values()].map((group) => {
    // oxlint-disable-next-line unicorn/no-array-sort -- cópia (Hermes sem toSorted)
    const sorted = [...group].sort((a, b) => a.route.position - b.route.position);
    const ref = sorted[0]!.route;
    const pending = sorted.filter((row) => ACTIONABLE.includes(row.view.status));
    const impeded = sorted.filter((row) => row.view.status === 'impeded').length;
    const done = Math.max(0, ref.total - pending.length - impeded);
    const next = pending[0]?.card.id ?? null;
    const urls = googleMapsLegs(pending.map((row) => row.card.location));
    return {
      id: ref.id,
      name: ref.name,
      progress: `${done} de ${ref.total} ${done === 1 ? 'feita' : 'feitas'}`,
      stops: sorted.map((row) => ({
        ...row.view,
        position: row.route.position,
        isNext: row.card.id === next,
      })),
      legs: urls.map((url, index) => {
        // O rótulo usa a posição das paradas (a mesma do cartão), não a conta das pendentes.
        const slice = pending.slice(
          index * GOOGLE_MAPS_LEG_SIZE,
          (index + 1) * GOOGLE_MAPS_LEG_SIZE,
        );
        return {
          url,
          label:
            urls.length === 1
              ? 'Abrir trajeto no Google Maps'
              : `Google Maps: paradas ${slice[0]!.route.position} a ${slice.at(-1)!.route.position}`,
        };
      }),
      wazeUrl: pending[0] ? wazeUrl(pending[0].card.location) : null,
    };
  });
}

/** Faixa da A1 sem rede; online, a faixa some. */
export function offlineBanner(online: boolean, pendingCount: number): string | null {
  if (online) return null;
  if (pendingCount === 0) return 'Sem conexão';
  return `Sem conexão · ${plural(pendingCount, 'envio', 'envios')} aguardando sinal`;
}

/**
 * Faixa da A1 com rede, quando a atualização falhou (API fora, tempo esgotado) e a lista é a
 * guardada: o agente sabe que ela pode estar velha (audit F9). `updatedAt`: última vez que o
 * cache recebeu dados do servidor.
 */
export function staleBanner(
  failed: boolean,
  online: boolean,
  updatedAt: number | null,
  now: Date,
): string | null {
  if (!failed || !online) return null;
  if (updatedAt === null) return 'Não foi possível atualizar as atividades';
  const ago = formatAgoPrecise(new Date(updatedAt).toISOString(), now);
  return `Não foi possível atualizar · última atualização ${ago}`;
}

/** Cabeçalho da A1: o nome da equipe quando é uma só; com várias, `{n} equipes`. */
export function teamHeader(cards: readonly AgentWorkOrderCard[]): string | null {
  const teams = new Map<string, string>();
  for (const card of cards) teams.set(teamKey(card), card.teamName);
  if (teams.size === 0) return null;
  if (teams.size === 1) return [...teams.values()][0]!;
  return `${teams.size} equipes`;
}

/** Envios que contam na faixa offline: os que ainda esperam na fila. */
export function pendingSendCount(queue: readonly OutboxItem[]): number {
  return queue.filter((item) => QUEUED_STATUSES.includes(item.status)).length;
}
