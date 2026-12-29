import { ApiError, ApiTimeoutError } from '@alocidadao/api-client';
import {
  AUTO_CONFIRM_AFTER_DAYS,
  REQUEST_STATUS_LABELS,
  type PhotoView,
  type RequestDetail,
  type RequestStatus,
} from '@alocidadao/shared';
import {
  Ban,
  Building2,
  Calendar,
  CircleAlert,
  CircleCheck,
  CirclePause,
  CircleHelp,
  CircleX,
  HardHat,
  Hourglass,
  MapPin,
  MessageSquare,
  type LucideIcon,
} from 'lucide-react-native';
import type { StatusNoticeTone } from '../ui/StatusNotice';
import type { TimelineStep } from '../ui/Timeline';
import { formatAgo, formatDateTime, formatDayTime, formatElapsed } from '../ui/format';
import { NetworkError } from '../offline/outbox';
import { UNKNOWN_PLACE } from './new-request';
import { serviceEndedFor } from './service-ended';

// Modelo das telas 6a–6d e da galeria (7), sem nada nativo (testável em Node).

export interface DetailNotice {
  tone: StatusNoticeTone;
  icon: LucideIcon;
  title: string;
  text: string;
}

/** Cartão "Relato da equipe" ou "Motivo da recusa". */
export interface DetailReport {
  kind: 'team' | 'rejection';
  title: string;
  date: string;
  text: string | null;
}

/** Linha da lista "Sua solicitação". */
export interface DetailFact {
  icon: LucideIcon;
  label: string;
  value: string;
}

/**
 * `created`: logo depois de enviar, um único caminho de saída ("Ver minhas solicitações").
 * `confirm_contest`: aguardando a confirmação do cidadão.
 */
export type DetailFooter = 'created' | 'confirm_contest' | null;

export interface DetailModel {
  title: string;
  subtitle: string;
  notice: DetailNotice;
  /** Fotos do cidadão ("Sua foto"). */
  before: PhotoView[];
  /** Fotos publicadas da equipe ("Depois do atendimento"); `null` esconde a coluna. */
  after: PhotoView[] | null;
  report: DetailReport | null;
  facts: DetailFact[];
  steps: TimelineStep[];
  footer: DetailFooter;
  /** Só a aberta pode ser cancelada: ação discreta no fim da tela, nunca no rodapé. */
  canCancel: boolean;
  /** Endereço (ou coordenadas) para a legenda da galeria. */
  place: string;
}

/** Hora da última vez em que a solicitação entrou no status. */
function lastAt(detail: RequestDetail, status: RequestStatus): string | null {
  let at: string | null = null;
  for (const event of statusEvents(detail)) if (event.status === status) at = event.at;
  return at;
}

/** Volta a `open` depois de outro status (contestação), se houve. */
function reopenedAt(detail: RequestDetail): string | null {
  let moved = false;
  let at: string | null = null;
  let previous: RequestStatus | null = null;
  for (const event of statusEvents(detail)) {
    if (event.status !== 'open') moved = true;
    // Saída da pendência para a triagem é devolução (linha própria), não reabertura.
    else if (moved && previous !== 'pending_utility') at = event.at;
    previous = event.status;
  }
  return at;
}

/** Mudanças de status da solicitação (sem as passagens de posto). */
function statusEvents(detail: RequestDetail): RequestDetail['timeline'] {
  return detail.timeline.filter((event) => !event.stationName);
}

const joinDot = (...parts: (string | null)[]) => parts.filter(Boolean).join(' · ');

/** Aviso de quem acabou de enviar: confirma que deu certo e diz onde acompanhar. */
const CREATED_NOTICE: DetailNotice = {
  tone: 'done',
  icon: CircleCheck,
  title: 'Pronto! Sua solicitação foi enviada',
  text: 'A prefeitura já recebeu seu pedido. Acompanhe o andamento por esta tela: você recebe um aviso a cada mudança.',
};

function serviceEndedNotice({
  tenantName,
  centralPhone,
}: {
  tenantName: string;
  centralPhone: string | null;
}): DetailNotice {
  const next = centralPhone
    ? `Para acompanhar, ligue para a central: ${centralPhone}.`
    : 'Para acompanhar, procure a prefeitura.';
  return {
    tone: 'open',
    icon: Building2,
    title: 'A prefeitura não atende mais pelo Alô Cidadão',
    text: `A ${tenantName} não atende mais pelo Alô Cidadão. ${next}`,
  };
}

function notice(detail: RequestDetail, now: Date, justCreated: boolean): DetailNotice {
  if (detail.serviceEnded && serviceEndedFor(detail.status, true)) {
    return serviceEndedNotice(detail.serviceEnded);
  }
  if (justCreated && detail.status === 'open') return CREATED_NOTICE;
  switch (detail.status) {
    case 'open':
      return {
        tone: 'open',
        icon: Hourglass,
        title: formatElapsed('open', detail.statusChangedAt, now),
        text: 'Aguardando a prefeitura analisar e encaminhar para uma equipe. Você recebe um aviso a cada mudança.',
      };
    case 'in_progress': {
      const who = detail.team ? `A ${detail.team.name}` : 'A prefeitura';
      return {
        tone: 'progress',
        icon: HardHat,
        title: formatElapsed('in_progress', detail.statusChangedAt, now),
        text: `${who} está cuidando da sua solicitação. Você recebe um aviso quando o serviço for concluído.`,
      };
    }
    case 'pending_utility':
      return {
        tone: 'open',
        icon: CirclePause,
        title: formatElapsed('pending_utility', detail.statusChangedAt, now),
        text: 'O reparo depende da concessionária responsável (a empresa de água, esgoto ou energia). Quando ela terminar a parte dela, a prefeitura retoma o serviço. Você recebe um aviso quando isso acontecer.',
      };
    case 'awaiting_confirmation':
      return {
        tone: 'awaiting',
        icon: CircleAlert,
        title: 'A prefeitura concluiu o atendimento',
        text: `Confira as fotos e diga se o problema foi resolvido. Sem resposta, confirmamos automaticamente em ${AUTO_CONFIRM_AFTER_DAYS} dias.`,
      };
    case 'rejected':
      return {
        tone: 'rejected',
        icon: CircleX,
        title: 'Solicitação recusada',
        text: 'Veja abaixo o motivo informado pela prefeitura.',
      };
    case 'completed':
      return {
        tone: 'done',
        icon: CircleCheck,
        // Vale para quem confirmou e para a confirmação automática: agradece o aviso, não a
        // confirmação.
        title: 'Problema resolvido',
        text: 'Obrigado por avisar a prefeitura. Esta solicitação foi encerrada.',
      };
    case 'cancelled':
      return {
        tone: 'open',
        icon: Ban,
        title: 'Cancelada',
        text: 'Você cancelou esta solicitação.',
      };
  }
}

function report(detail: RequestDetail): DetailReport | null {
  if (detail.status === 'rejected' && detail.rejection) {
    return {
      kind: 'rejection',
      title: 'Motivo da recusa',
      date: formatDayTime(detail.rejection.at),
      text: detail.rejection.reason,
    };
  }
  if (detail.completion) {
    return {
      kind: 'team',
      title: detail.team?.name ?? 'Equipe da prefeitura',
      date: `Concluído em ${formatDayTime(detail.completion.publishedAt)}`,
      text: detail.completion.publicNote,
    };
  }
  return null;
}

function steps(detail: RequestDetail, now: Date): TimelineStep[] {
  const { status } = detail;
  const openedAt = reopenedAt(detail) ?? detail.createdAt;
  const at = (s: RequestStatus) => lastAt(detail, s) ?? detail.statusChangedAt;

  // Pendência da concessionária (#14) e devolução para a triagem, depois da (re)abertura, na
  // ordem em que aconteceram. A observação do gestor vai na linha da pendência.
  const exceptions: { at: string; step: TimelineStep }[] = [];
  let previous: RequestStatus | null = null;
  for (const event of statusEvents(detail)) {
    if (event.at >= openedAt) {
      if (event.status === 'pending_utility') {
        exceptions.push({
          at: event.at,
          step: {
            title: REQUEST_STATUS_LABELS.pending_utility,
            detail: joinDot(formatDayTime(event.at), event.publicComment ?? null),
            state: 'done',
          },
        });
      } else if (event.status === 'open' && previous === 'pending_utility') {
        exceptions.push({
          at: event.at,
          step: {
            title: 'De volta à análise da prefeitura',
            detail: formatDayTime(event.at),
            state: 'done',
          },
        });
      }
    }
    previous = event.status;
  }
  const lastException = exceptions.at(-1);
  // A última vira a atual enquanto a solicitação está nela (pendente, ou aberta depois da devolução).
  if (lastException && (status === 'pending_utility' || status === 'open')) {
    lastException.step = {
      ...lastException.step,
      state: 'current',
      detail:
        status === 'open'
          ? `${lastException.step.detail} · ${formatAgo(lastException.at, now)}`
          : lastException.step.detail,
    };
  }
  const pendingComments = new Set(
    statusEvents(detail)
      .filter((event) => event.status === 'pending_utility')
      .map((event) => event.publicComment ?? null),
  );

  // Reaberta pela contestação: a linha diz isso e a abertura original fica antes, com a mesma
  // data do cartão "Aberta em" (antes só aparecia "Aberta" na hora da reabertura, M05).
  const reopened = reopenedAt(detail) !== null;
  const openedTitle = reopened ? 'Reaberta após contestação' : 'Aberta';
  const openedStep: TimelineStep =
    status === 'open' && !lastException
      ? {
          title: openedTitle,
          detail: `${formatDayTime(openedAt)} · ${formatAgo(openedAt, now)}`,
          state: 'current',
        }
      : { title: openedTitle, detail: formatDayTime(openedAt), state: 'done' };
  const opened: TimelineStep[] = reopened
    ? [{ title: 'Aberta', detail: formatDayTime(detail.createdAt), state: 'done' }, openedStep]
    : [openedStep];

  const stationSteps: TimelineStep[] = detail.timeline
    .filter((event) => Boolean(event.stationName))
    .map((event) => ({
      title: `Encaminhada para ${event.stationName}`,
      // Num fluxo que mostra a etapa pendente ao cidadão, a observação já vai na linha do status.
      detail: joinDot(
        formatDayTime(event.at),
        event.status === 'pending_utility' && pendingComments.has(event.publicComment ?? null)
          ? null
          : (event.publicComment ?? null),
      ),
      state: 'done',
    }));
  const exceptionSteps = exceptions.map((entry) => entry.step);

  // Recusada e cancelada terminam ali: as etapas seguintes não acontecem.
  if (status === 'rejected') {
    return [
      ...opened,
      ...stationSteps,
      ...exceptionSteps,
      {
        title: 'Recusada',
        detail: formatDayTime(detail.rejection?.at ?? at('rejected')),
        state: 'rejected',
      },
    ];
  }
  if (status === 'cancelled') {
    return [
      ...opened,
      ...stationSteps,
      ...exceptionSteps,
      { title: 'Cancelada', detail: formatDayTime(at('cancelled')), state: 'rejected' },
    ];
  }

  const team = detail.team?.name ?? null;
  const assignedAt = lastAt(detail, 'in_progress');
  // Atendimento que já aconteceu depois da (re)abertura entra na ordem das exceções; o que ainda
  // não aconteceu (ou ficou para trás numa devolução) vem como próxima etapa.
  const attendedHappened = status !== 'open' && assignedAt !== null && assignedAt >= openedAt;
  const attended: TimelineStep = !attendedHappened
    ? { title: 'Em atendimento', detail: 'Encaminhamento para uma equipe', state: 'future' }
    : status === 'in_progress'
      ? {
          title: 'Em atendimento',
          detail: joinDot(team, `desde ${formatDayTime(at('in_progress'))}`),
          state: 'current',
        }
      : {
          title: 'Em atendimento',
          detail: joinDot(team, formatDayTime(assignedAt)),
          state: 'done',
        };

  const finished = status === 'awaiting_confirmation' || status === 'completed';
  const publishedAt = detail.completion?.publishedAt ?? lastAt(detail, 'awaiting_confirmation');
  const execution: TimelineStep = finished
    ? {
        title: 'Concluída pela equipe',
        detail: publishedAt ? formatDayTime(publishedAt) : '',
        state: 'done',
      }
    : { title: 'Conclusão pela equipe', detail: 'Execução do serviço', state: 'future' };

  const confirmation: TimelineStep =
    status === 'awaiting_confirmation'
      ? { title: 'Sua confirmação', detail: 'Aguardando você', state: 'waiting' }
      : status === 'completed'
        ? { title: 'Sua confirmação', detail: formatDayTime(at('completed')), state: 'done' }
        : { title: 'Sua confirmação', detail: 'Depois da conclusão', state: 'future' };

  if (!attendedHappened) {
    return [...opened, ...stationSteps, ...exceptionSteps, attended, execution, confirmation];
  }
  // Uma linha só de atendimento, na data do último: as exceções antes dela ficam antes.
  const before = exceptions.filter((entry) => entry.at < assignedAt).map((entry) => entry.step);
  const after = exceptions.filter((entry) => entry.at >= assignedAt).map((entry) => entry.step);
  return [...opened, ...stationSteps, ...before, attended, ...after, execution, confirmation];
}

export interface DetailOptions {
  /** Aberta agora pelo cidadão (vindo da tela Nova solicitação). */
  justCreated?: boolean;
}

export function toDetailModel(
  detail: RequestDetail,
  now: Date = new Date(),
  { justCreated = false }: DetailOptions = {},
): DetailModel {
  const created = justCreated && detail.status === 'open';
  const ended = serviceEndedFor(detail.status, detail.serviceEnded != null);
  const place = detail.address?.trim() || UNKNOWN_PLACE;
  const facts: DetailFact[] = [{ icon: MapPin, label: 'Local', value: place }];
  if (detail.description.trim()) {
    facts.push({ icon: MessageSquare, label: 'Sua observação', value: detail.description });
  }
  // Problema e respostas da abertura, com o texto da pergunta como era quando o cidadão respondeu.
  if (detail.problem) {
    facts.push({ icon: CircleHelp, label: 'Problema', value: detail.problem.name });
  }
  for (const answer of detail.answers) {
    facts.push({ icon: CircleHelp, label: answer.label, value: answer.display });
  }
  facts.push({ icon: Calendar, label: 'Aberta em', value: formatDateTime(detail.createdAt) });

  const after = detail.completion?.photos ?? [];
  return {
    title: detail.categoryName,
    subtitle: `Protocolo ${detail.protocol}`,
    notice: notice(detail, now, justCreated),
    before: detail.photos,
    after: after.length > 0 ? after : null,
    report: report(detail),
    facts,
    steps: steps(detail, now),
    footer: created
      ? 'created'
      : detail.status === 'awaiting_confirmation' && !ended
        ? 'confirm_contest'
        : null,
    canCancel: detail.status === 'open',
    place,
  };
}

/** Foto da galeria (7) com a legenda e a linha de data e local. */
export interface GalleryPhoto {
  url: string;
  caption: string;
  meta: string;
}

/** As fotos do cidadão e, depois, as da equipe, na ordem da galeria. */
export function toGalleryPhotos(model: DetailModel): GalleryPhoto[] {
  const toItem = (caption: string) => (photo: PhotoView) => ({
    url: photo.url,
    caption,
    meta: `${formatDateTime(photo.takenAt)} · ${model.place}`,
  });
  return [
    ...model.before.map((photo: PhotoView) => ({
      url: photo.url,
      caption: photo.purpose === 'contest' ? 'Sua foto · contestação' : 'Sua foto · abertura',
      meta: `${formatDateTime(photo.takenAt)} · ${model.place}`,
    })),
    ...(model.after ?? []).map(toItem('Depois do atendimento')),
  ];
}

/** Galeria aberta com as fotos em JSON no parâmetro; parâmetro estragado vira lista vazia. */
export function parseGalleryPhotos(raw: unknown): GalleryPhoto[] {
  if (typeof raw !== 'string') return [];
  try {
    const list: unknown = JSON.parse(raw);
    if (!Array.isArray(list)) return [];
    return list.filter(
      (p): p is GalleryPhoto =>
        typeof p === 'object' &&
        p !== null &&
        typeof (p as GalleryPhoto).url === 'string' &&
        typeof (p as GalleryPhoto).caption === 'string' &&
        typeof (p as GalleryPhoto).meta === 'string',
    );
  } catch {
    return [];
  }
}

/** Cancelar, confirmar e contestar exigem rede: não entram na fila. */
export const NO_NETWORK_MESSAGE = 'Sem internet. Tente de novo quando conectar.';
const STATUS_CHANGED_MESSAGE = 'A situação desta solicitação mudou. Confira de novo.';
const SERVICE_ENDED_MESSAGE = 'A prefeitura não atende mais pelo Alô Cidadão.';
const FALLBACK_MESSAGE = 'Algo deu errado. Tente de novo.';

/** Erros do envio que vêm do aparelho sem resposta do servidor (o resto é resposta dele). */
const SESSION_CODES = ['unauthorized', 'signed_out'];
const SERVER_ANSWERED = /^(put|uploads|http)_\d+$|^invalid_/;

/** O que fazer quando uma ação falha: voltar ao login ou mostrar a mensagem. */
export type ActionFailure = { kind: 'session' } | { kind: 'message'; message: string };

/** Sem rede, sessão recusada, status que mudou no caminho ou erro geral. */
export function actionFailure(error: unknown): ActionFailure {
  const message = (text: string): ActionFailure => ({ kind: 'message', message: text });
  if (error instanceof ApiError) {
    if (error.status === 401) return { kind: 'session' };
    const code = (error.body as { code?: unknown } | null)?.code;
    if (error.status === 409 && code === 'invalid_status') return message(STATUS_CHANGED_MESSAGE);
    if (error.status === 409 && code === 'tenant_suspended') return message(SERVICE_ENDED_MESSAGE);
    return message(FALLBACK_MESSAGE);
  }
  if (error instanceof NetworkError) {
    if (SESSION_CODES.includes(error.message)) return { kind: 'session' };
    return message(SERVER_ANSWERED.test(error.message) ? FALLBACK_MESSAGE : NO_NETWORK_MESSAGE);
  }
  // O fetch sem rede rejeita com TypeError; o tempo esgotado tem erro próprio.
  if (error instanceof ApiTimeoutError || error instanceof TypeError) {
    return message(NO_NETWORK_MESSAGE);
  }
  return message(FALLBACK_MESSAGE);
}
