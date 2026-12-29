import type { IconGroup, RequestCard, RequestListFilter } from '@alocidadao/shared';
import { CircleX, WifiOff } from 'lucide-react-native';
import type { CreateRequestPayload, OutboxItem } from '../offline/outbox';
import type { SentRequest } from '../offline/outbox-state';
import { statusBadge, type StatusBadgeStyle } from '../ui/category';
import { formatShortDate } from '../ui/format';
import type { CardPlace } from '../ui/RequestCard';
import { UNKNOWN_PLACE } from './new-request';
import { serviceEndedFor } from './service-ended';

// Modelos dos cartões da tela 4 (testável em Node, com os ícones do lucide simulados).

export { UNKNOWN_PLACE };

/** O endereço como o cartão mostra: sempre presente, com o texto de ponto sem nome. */
export function cardPlace(address: string | null): CardPlace {
  const label = address?.trim();
  return label ? { label, known: true } : { label: UNKNOWN_PLACE, known: false };
}

export interface CardModel {
  key: string;
  title: string;
  place: CardPlace;
  icon: string | null;
  iconGroup: IconGroup;
  badge: StatusBadgeStyle;
  /** `'Hoje, 08:12'`. O protocolo fica só no detalhe: na lista, quem diferencia é o lugar. */
  meta: string;
  /** Aguardando a confirmação do cidadão: borda `warning` 2 e botão de ação. */
  needsAction: boolean;
  href: string;
}

/** Lista vazia: cada filtro diz o que falta nele, sem sugerir que as outras sumiram. */
export function emptyListTexts(filter: RequestListFilter): { title: string; body: string } {
  if (filter === 'active') {
    return {
      title: 'Nada em andamento',
      body: 'As solicitações que a prefeitura ainda está atendendo aparecem aqui.',
    };
  }
  if (filter === 'done') {
    return {
      title: 'Nenhuma concluída por enquanto',
      body: 'Quando uma solicitação for resolvida, recusada ou cancelada, ela aparece aqui.',
    };
  }
  return {
    title: 'Nenhuma solicitação ainda',
    body: 'Toque em Nova para avisar a prefeitura sobre um problema.',
  };
}

/** Detalhe da solicitação (Task 10). */
export const requestHref = (id: string) => `/(app)/solicitacao/${id}`;

export function toCardModel(card: RequestCard, now: Date = new Date()): CardModel {
  const ended = serviceEndedFor(card.status, card.serviceEnded);
  // Data da última mudança, ao lado do status: a lista vem nessa ordem, e a data da abertura
  // fazia a ordem parecer aleatória (M10). A abertura fica no detalhe ("Aberta em").
  const date = formatShortDate(card.statusChangedAt, now);
  return {
    key: card.id,
    title: card.categoryName,
    place: cardPlace(card.address),
    icon: card.icon,
    iconGroup: card.iconGroup,
    badge: statusBadge(card.status),
    meta: ended ? `${date} · Prefeitura fora do Alô Cidadão` : date,
    // Prefeitura fora do Alô Cidadão: não há mais confirmação a pedir.
    needsAction: card.status === 'awaiting_confirmation' && !ended,
    href: requestHref(card.id),
  };
}

/** Motivo de uma solicitação da fila recusada pela API (não há nova tentativa). */
export type QueuedRejection =
  | {
      code: 'municipality_not_served';
      municipality: { name: string; state: string } | null;
    }
  | { code: 'category_unavailable' }
  /** O formulário ou os problemas do tipo mudaram depois do relato. */
  | { code: 'form_changed' }
  /** A API exige o que esta versão do app não manda (o problema): só atualizando. */
  | { code: 'app_outdated' }
  /** Outra recusa da API (foto sumida, envio inválido): também só sai com "Remover". */
  | { code: 'send_failed' }
  /** Falha que pode passar (servidor fora, erro inesperado): tem "Tentar de novo". */
  | { code: 'send_retryable' };

/**
 * Solicitação ainda na fila offline, como a tela 4 precisa dela. A Task 9 monta este objeto
 * a partir do item `create_request` da fila (`rejection` vem do item recusado).
 */
export interface QueuedRequest {
  id: string;
  categoryName: string;
  icon: string | null;
  iconGroup: IconGroup;
  address: string | null;
  createdAt: string;
  rejection: QueuedRejection | null;
}

export interface QueuedCardModel {
  key: string;
  /** Id do item na fila (para "Remover"). */
  id: string;
  title: string;
  place: CardPlace;
  icon: string | null;
  iconGroup: IconGroup;
  badge: StatusBadgeStyle;
  /** Só a data, como nos cartões do servidor. */
  meta: string;
  rejectionReason: string | null;
  /** Recusada: o cidadão tira o item da fila com "Remover". */
  canRemove: boolean;
  /** Falha que pode passar: o cidadão manda de novo com "Tentar de novo" (audit F8). */
  canRetry: boolean;
}

const WAITING_BADGE: StatusBadgeStyle = {
  label: 'Aguardando internet',
  icon: WifiOff,
  bg: 'warningSoft',
  fg: 'warning',
};

const NOT_SENT_BADGE: StatusBadgeStyle = {
  label: 'Não enviada',
  icon: CircleX,
  bg: 'dangerSoft',
  fg: 'danger',
};

/** Texto do motivo: o título da 5c, ou o tipo que a prefeitura não atende mais. */
export function rejectionReason(rejection: QueuedRejection): string {
  if (rejection.code === 'category_unavailable') {
    return 'Este tipo de solicitação não está disponível nesta cidade.';
  }
  if (rejection.code === 'form_changed') {
    return 'O formulário deste tipo mudou. Registre a solicitação de novo.';
  }
  if (rejection.code === 'app_outdated') return 'Atualize o app e registre a solicitação de novo.';
  if (rejection.code === 'send_failed') return 'Não foi possível enviar esta solicitação.';
  if (rejection.code === 'send_retryable') {
    return 'Não foi possível enviar agora. Tente de novo em alguns minutos.';
  }
  return rejection.municipality
    ? `${rejection.municipality.name} ainda não usa o Alô Cidadão`
    : 'Sua cidade ainda não usa o Alô Cidadão';
}

export function toQueuedCardModel(item: QueuedRequest, now: Date = new Date()): QueuedCardModel {
  return {
    key: `queued:${item.id}`,
    id: item.id,
    title: item.categoryName,
    place: cardPlace(item.address),
    icon: item.icon,
    iconGroup: item.iconGroup,
    badge: item.rejection ? NOT_SENT_BADGE : WAITING_BADGE,
    meta: formatShortDate(item.createdAt, now),
    rejectionReason: item.rejection ? rejectionReason(item.rejection) : null,
    canRemove: item.rejection !== null,
    canRetry: item.rejection?.code === 'send_retryable',
  };
}

/** Itens da fila que a tela 4 mostra: esperando envio ou recusados. */
const VISIBLE_STATUSES: readonly OutboxItem['status'][] = [
  'pending',
  'sending',
  'rejected',
  'failed',
];

function queuedRejection(item: OutboxItem): QueuedRejection | null {
  if (item.status === 'failed') {
    return item.retryable ? { code: 'send_retryable' } : { code: 'send_failed' };
  }
  if (item.status !== 'rejected') return null;
  if (item.rejection?.code === 'municipality_not_served') {
    const m = item.rejection.municipality;
    return {
      code: 'municipality_not_served',
      municipality: m ? { name: m.name, state: m.state } : null,
    };
  }
  const code = item.rejection?.code;
  if (code === 'category_unavailable' || code === 'activity_link_only') {
    return { code: 'category_unavailable' };
  }
  if (code === 'problem_required') return { code: 'app_outdated' };
  if (
    code === 'form_changed' ||
    code === 'form_invalid' ||
    code === 'problem_invalid' ||
    code === 'anonymous_not_allowed'
  ) {
    return { code: 'form_changed' };
  }
  return { code: 'send_failed' };
}

/**
 * Solicitações da fila offline para a tela 4, a mais nova primeiro. As enviadas por uma
 * passada (`sent`) continuam como cartão da fila até a lista do servidor (`serverRequestIds`,
 * `null` antes de ela chegar) trazê-las: o cartão nunca some sem o do servidor no lugar.
 */
export function toQueuedRequests(
  items: readonly OutboxItem[],
  sent: readonly SentRequest[] = [],
  serverRequestIds: ReadonlySet<string> | null = null,
): QueuedRequest[] {
  const visible = items.filter(
    (item) => item.kind === 'create_request' && VISIBLE_STATUSES.includes(item.status),
  );
  const shown = new Set(visible.map((item) => item.id));
  const delivered = sent
    .filter((s) => !shown.has(s.item.id) && !serverRequestIds?.has(s.requestId))
    // Enviada: sem recusa, o cartão é o mesmo de quando esperava a internet.
    .map((s): OutboxItem => ({ ...s.item, status: 'sending', rejection: null }));
  return (
    [...visible, ...delivered]
      // O Hermes não tem `toSorted`; o spread já é uma cópia, então ordenar nela é seguro.
      // oxlint-disable-next-line unicorn/no-array-sort
      .sort((a, b) => b.createdAt - a.createdAt)
      .map((item) => {
        const payload = item.payload as CreateRequestPayload;
        return {
          id: item.id,
          categoryName: payload.display.categoryName,
          icon: payload.display.icon,
          iconGroup: payload.display.iconGroup,
          address: payload.address ?? null,
          createdAt: new Date(item.createdAt).toISOString(),
          rejection: queuedRejection(item),
        };
      })
  );
}

/** Ids (do servidor) das enviadas que a lista do servidor já trouxe. */
export function settledSentRequests(
  sent: readonly SentRequest[],
  cards: readonly RequestCard[],
): string[] {
  const ids = new Set(cards.map((card) => card.id));
  return sent.filter((s) => ids.has(s.requestId)).map((s) => s.requestId);
}
