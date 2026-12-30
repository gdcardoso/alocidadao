import {
  MAX_LOCATION_ADJUST_M,
  PROBLEM_OTHER,
  descriptionVisible,
  distanceMeters,
  preselectedProblem,
  type CategoryOption,
  type GeoPoint,
  type LocateResponse,
  type RequestStatus,
  type SimilarOccurrence,
} from '@alocidadao/shared';
import type { CreateRequestPayload } from '../offline/outbox';
import { formatDistance } from '../ui/format';
import {
  answersPayload,
  keepAnswers,
  openingErrors,
  type DraftAnswers,
  type DraftValue,
} from './form-answers';

// Regras da Nova solicitação (telas 5, 5b e 5c), sem nada nativo (testável em Node).

export interface NewRequestDraft {
  /** Fotos já reduzidas, na ordem em que foram tiradas. */
  photos: string[];
  category: CategoryOption | null;
  /** Posição lida do GPS. */
  gps: GeoPoint | null;
  /** Ponto do relato (o GPS ou o ajustado no mapa). */
  location: GeoPoint | null;
  /** Endereço do aparelho; `null` enquanto busca ou sem endereço (ver `draftPlaceText`). */
  address: string | null;
  description: string;
  /** Problema escolhido no select: o id, `PROBLEM_OTHER` ou nada ainda (RF-30). */
  problemId: string | undefined;
  /** Respostas do formulário da atividade, pelo id do campo. */
  answers: DraftAnswers;
  /** "Solicitar anonimato", quando o formulário permite (RF-32). */
  anonymous: boolean;
}

export const MAX_DESCRIPTION_LENGTH = 2000;

/** Os erros do rascunho pela regra da API; sem tipo escolhido, nenhum. */
export function draftErrors(draft: NewRequestDraft) {
  return openingErrors({
    ...draft,
    description: sentDescription(draft),
    photoCount: draft.photos.length,
  });
}

/**
 * A observação que vai no envio: a digitada, quando o formulário mostra o campo (ou "Outro"
 * foi escolhido). Escondida, não vai, mas o texto fica no rascunho se o cidadão voltar atrás.
 */
export function sentDescription(draft: NewRequestDraft): string {
  const { category } = draft;
  if (category && !descriptionVisible(category.form, draft.problemId)) return '';
  return draft.description.trim().slice(0, MAX_DESCRIPTION_LENGTH);
}

/**
 * O tipo escolhido na grade. Ficam as respostas que ainda valem e o problema, se ele for do
 * tipo; sem problema, o select já vem marcado quando só há uma opção. O anonimato sai quando o
 * formulário do tipo não o permite.
 */
export function chooseCategory(draft: NewRequestDraft, category: CategoryOption): NewRequestDraft {
  const keepsProblem =
    draft.problemId !== undefined &&
    (draft.problemId === PROBLEM_OTHER
      ? category.allowOther
      : category.problems.some((problem) => problem.id === draft.problemId));
  return {
    ...draft,
    category,
    problemId: keepsProblem
      ? draft.problemId
      : preselectedProblem(category.problems, category.allowOther),
    answers: keepAnswers(category, draft.answers),
    anonymous: draft.anonymous && category.form.allowAnonymous,
  };
}

/** Tipo que só leva ao site da prefeitura: a tela mostra os links, sem envio. */
export function isLinkOnly(category: CategoryOption | null): boolean {
  return category?.mode === 'link_only';
}

/** Um tipo de solicitação escolhido, o local lido e a abertura de acordo com o formulário. */
export function canSubmit(draft: NewRequestDraft): boolean {
  return (
    draft.category !== null &&
    !isLinkOnly(draft.category) &&
    draft.location !== null &&
    draftErrors(draft).length === 0
  );
}

/** "uma foto", "2 fotos": o que falta de fotos. */
function photosMissing(draft: NewRequestDraft): string {
  const min = draft.category?.form.photos.min ?? 1;
  const missing = Math.max(1, min - draft.photos.length);
  return missing === 1
    ? draft.photos.length === 0
      ? 'uma foto'
      : 'mais uma foto'
    : `${missing} fotos`;
}

/**
 * O que falta para o "Enviar solicitação" ficar ativo, para o leitor de tela dizer por que o
 * botão está desativado (audit A3). `null` quando já dá para enviar.
 */
export function missingForSubmit(draft: NewRequestDraft): string | null {
  const missing: string[] = [];
  const errors = draft.category ? draftErrors(draft) : [];
  const has = (field: string) => errors.some((error) => error.field === field);
  const photoError = errors.find((error) => error.field === 'photos');
  if (!draft.category) {
    if (draft.photos.length === 0) missing.push('uma foto');
  } else if (photoError?.code === 'not_allowed' || photoError?.code === 'too_many') {
    missing.push('remover fotos a mais');
  } else if (photoError) {
    missing.push(photosMissing(draft));
  }
  if (draft.location === null) missing.push('a localização');
  if (draft.category === null) missing.push('o tipo de solicitação');
  else {
    if (has('problem')) missing.push('o problema');
    if (has('description')) missing.push('a observação');
    const known = new Set(['problem', 'description', 'photos', 'anonymous']);
    if (errors.some((error) => !known.has(error.field))) missing.push('os campos do formulário');
  }
  if (missing.length === 0) return null;
  const list =
    missing.length === 1 ? missing[0]! : `${missing.slice(0, -1).join(', ')} e ${missing.at(-1)!}`;
  return `Para enviar: ${list}.`;
}

/** Resposta que o cidadão deu: texto em branco não conta; sim/não e confirmação contam. */
function isAnswered(value: DraftValue): boolean {
  return typeof value === 'boolean' || value.trim() !== '';
}

/** O cidadão moveu o ponto no mapa: o local do relato não é mais o lido do GPS. */
function locationAdjusted(draft: NewRequestDraft): boolean {
  const { gps, location } = draft;
  return (
    gps !== null && location !== null && (gps.lat !== location.lat || gps.lng !== location.lng)
  );
}

/**
 * Algo que se perderia ao fechar a tela (RF-12 do #48): foto, observação, resposta do formulário,
 * ponto ajustado no mapa ou anonimato marcado. A atividade escolhida, sozinha, não conta: é o
 * primeiro passo da abertura, e escolher de novo custa um toque. O problema também não conta,
 * porque o `chooseCategory` já o marca quando há uma opção só.
 */
export function hasDraftData(draft: NewRequestDraft): boolean {
  return (
    draft.photos.length > 0 ||
    draft.description.trim() !== '' ||
    Object.values(draft.answers).some(isAnswered) ||
    locationAdjusted(draft) ||
    draft.anonymous
  );
}

/** Payload da fila (sem fotos e conexão, que entram no envio). */
export function buildCreateInput(
  draft: NewRequestDraft,
  now: Date,
  ids: { clientActionId: string; occurrenceId?: string },
): CreateRequestPayload {
  const { category, gps, location } = draft;
  if (!category || !gps || !location) throw new Error('Rascunho incompleto');
  const description = sentDescription(draft);
  const answers = answersPayload(category, draft.answers);
  return {
    clientActionId: ids.clientActionId,
    categoryId: category.id,
    occurredAt: now.toISOString(),
    gpsLocation: gps,
    location,
    ...(draft.address ? { address: draft.address.slice(0, 300) } : {}),
    ...(description ? { description } : {}),
    ...(ids.occurrenceId ? { occurrenceId: ids.occurrenceId } : {}),
    ...(draft.problemId ? { problemId: draft.problemId } : {}),
    ...(answers ? { answers } : {}),
    ...(draft.anonymous ? { anonymous: true } : {}),
    display: { categoryName: category.name, icon: category.icon, iconGroup: category.iconGroup },
  };
}

/** Raio da Terra igual ao de `distanceMeters`. */
const EARTH_RADIUS_M = 6_371_008.8;
/** Folga para o arredondamento não deixar o ponto um fio além do limite do servidor. */
const CLAMP_MARGIN_M = 0.5;

const toRad = (deg: number) => (deg * Math.PI) / 180;
const toDeg = (rad: number) => (rad * 180) / Math.PI;

/** Ponto a `distanceM` da origem, no rumo `bearing` (radianos, a partir do norte). */
function destination(origin: GeoPoint, bearing: number, distanceM: number): GeoPoint {
  const lat1 = toRad(origin.lat);
  const lng1 = toRad(origin.lng);
  const angular = distanceM / EARTH_RADIUS_M;
  const lat = Math.asin(
    Math.sin(lat1) * Math.cos(angular) + Math.cos(lat1) * Math.sin(angular) * Math.cos(bearing),
  );
  const lng =
    lng1 +
    Math.atan2(
      Math.sin(bearing) * Math.sin(angular) * Math.cos(lat1),
      Math.cos(angular) - Math.sin(lat1) * Math.sin(lat),
    );
  return { lat: toDeg(lat), lng: toDeg(lng) };
}

/**
 * O ponto mais perto do candidato a até `MAX_LOCATION_ADJUST_M` do GPS: o próprio candidato,
 * ou o ponto na mesma direção, no limite.
 */
export function limitAdjust(gps: GeoPoint, candidate: GeoPoint): GeoPoint {
  if (distanceMeters(gps, candidate) <= MAX_LOCATION_ADJUST_M) return candidate;
  const lat1 = toRad(gps.lat);
  const lat2 = toRad(candidate.lat);
  const dLng = toRad(candidate.lng - gps.lng);
  // Rumo inicial do GPS para o candidato.
  const bearing = Math.atan2(
    Math.sin(dLng) * Math.cos(lat2),
    Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng),
  );
  return destination(gps, bearing, MAX_LOCATION_ADJUST_M - CLAMP_MARGIN_M);
}

/** Contorno do círculo de `radiusM` em volta do ponto, como `[lng, lat]` (para o mapa). */
export function circleRing(center: GeoPoint, radiusM: number, steps = 64): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const p = destination(center, (2 * Math.PI * (i % steps)) / steps, radiusM);
    ring.push([p.lng, p.lat]);
  }
  return ring;
}

export type NewRequestFlow = 'not_served' | 'pick_similar' | 'submit' | 'queue';

/**
 * O que o "Enviar solicitação" faz. Sem rede (ou sem resposta do `locate`), vai para a fila;
 * fora de prefeitura cliente, 5c; com relato parecido, 5b; senão, envia.
 */
export function decideFlow(
  online: boolean,
  locate: LocateResponse | null,
  similar: readonly SimilarOccurrence[],
): NewRequestFlow {
  if (!online || !locate) return 'queue';
  if (locate.status === 'not_served') return 'not_served';
  return similar.length > 0 ? 'pick_similar' : 'submit';
}

/**
 * Como o relato vai para a fila. `online` é o aparelho com rede: só sem ela o item conta como
 * criado offline. `sendNow` envia na hora; com rede mas sem a resposta do `locate`, o item vai
 * só para a fila e `syncAfter` dispara a fila logo em seguida.
 */
export function sendMode(
  flow: 'submit' | 'queue',
  online: boolean,
): { online: boolean; sendNow: boolean; syncAfter: boolean } {
  const sendNow = online && flow === 'submit';
  return { online, sendNow, syncAfter: online && !sendNow };
}

/**
 * O tipo escolhido diante dos tipos da prefeitura que o `locate` do envio achou: o mesmo tipo
 * (como essa prefeitura o descreve) ou `null` quando ela não o oferece (o cidadão escolhe de
 * novo). Acontece quando a grade veio da última prefeitura guardada.
 */
export function categoryAfterLocate(
  chosen: CategoryOption,
  categories: readonly CategoryOption[],
): CategoryOption | null {
  return categories.find((c) => c.id === chosen.id) ?? null;
}

/**
 * O rascunho diante dos tipos que o `locate` trouxe (no envio, ou depois de `form_changed`): o
 * tipo como esta prefeitura o descreve agora, com o problema e as respostas que ainda valem.
 * `category_unavailable`: a prefeitura não oferece mais o tipo (o cidadão escolhe outro).
 * `form_changed`: o formulário ou os problemas mudaram e falta algo (o cidadão confere antes de
 * enviar). `ok`: pode enviar com `draft`.
 */
export function checkAfterLocate(
  draft: NewRequestDraft,
  categories: readonly CategoryOption[],
): { kind: 'ok' | 'category_unavailable' | 'form_changed'; draft: NewRequestDraft } {
  if (!draft.category) return { kind: 'category_unavailable', draft };
  const category = categoryAfterLocate(draft.category, categories);
  if (!category || isLinkOnly(category)) {
    return {
      kind: 'category_unavailable',
      draft: { ...draft, category: null, problemId: undefined, answers: {}, anonymous: false },
    };
  }
  const next = chooseCategory(draft, category);
  return { kind: draftErrors(next).length > 0 ? 'form_changed' : 'ok', draft: next };
}

/** A ocorrência parecida mais perto (a que a 5b mostra). */
export function closestSimilar(list: readonly SimilarOccurrence[]): SimilarOccurrence | null {
  return list.reduce<SimilarOccurrence | null>(
    (best, item) => (best === null || item.distanceM < best.distanceM ? item : best),
    null,
  );
}

/**
 * "Rua das Flores, 120 — Centro", com o que o aparelho souber. O bairro não se repete: em
 * loteamentos de quadra, o geocodificador da Apple devolve a quadra como rua e como bairro
 * (ex.: rua "QD 108", número "LT 22", bairro "QD 108").
 */
export function formatAddress(parts: {
  street: string | null;
  streetNumber: string | null;
  district: string | null;
}): string | null {
  const street = parts.street
    ? parts.streetNumber
      ? `${parts.street}, ${parts.streetNumber}`
      : parts.street
    : null;
  const district = parts.district?.trim() || null;
  const repeated =
    district !== null && !!parts.street?.toLowerCase().includes(district.toLowerCase());
  if (street && district && !repeated) return `${street} — ${district}`;
  if (street) return street;
  return district;
}

/** Ponto sem endereço (o aparelho não achou a rua), na lista e no detalhe. */
export const UNKNOWN_PLACE = 'Local marcado no mapa';

/** Pílula de local da Nova: o endereço, a busca dele ou o convite a conferir no mapa. */
export function draftPlaceText(address: string | null, lookupDone: boolean): string {
  if (address) return address;
  return lookupDone ? 'Endereço não encontrado. Confira o ponto no mapa.' : 'Buscando o endereço…';
}

/** Fase da leitura do local na abertura da Nova. */
export type LocationPhase = 'locating' | 'ready' | 'unavailable';

/**
 * Texto da pílula do local. Sem GPS, diz o que fazer, não só que falhou: o ponto fica a até
 * 200 m dele.
 */
export function locationPillText(
  phase: LocationPhase,
  draft: Pick<NewRequestDraft, 'location' | 'address'>,
  addressLookedUp: GeoPoint | null,
): string {
  if (phase === 'locating') return 'Buscando sua localização…';
  if (phase === 'unavailable' || !draft.location)
    return 'Não encontramos sua localização. Ligue a localização do aparelho ou vá para céu aberto.';
  return draftPlaceText(draft.address, addressLookedUp === draft.location);
}

/** Distância da 5b. Abaixo de 15 m o GPS não separa "aqui" de "ali". */
export function similarDistanceLabel(meters: number): string {
  if (meters < 15) return 'Bem perto de você';
  return `A ${formatDistance(meters)} de você`;
}

/**
 * Selo da ocorrência parecida (5b): o status que quem entrar passa a ver. Triagem é "Aberta";
 * a pendente da concessionária mostra o próprio selo, para o cidadão saber que vai esperar (#14).
 */
export function similarBadgeStatus(status: SimilarOccurrence['status']): RequestStatus {
  if (status === 'triage') return 'open';
  return status;
}

/** Coordenadas com 5 casas (app do agente, que navega até o ponto). */
export function formatCoordinates(point: GeoPoint): string {
  return `${point.lat.toFixed(5)}, ${point.lng.toFixed(5)}`;
}

/** "6 pessoas pediram" (5b). */
export function reportCountLabel(count: number): string {
  return count === 1 ? '1 pessoa pediu' : `${count} pessoas pediram`;
}

/** Textos da 5c, com ou sem o município do ponto. */
export function notServedTexts(municipality: { name: string; state: string } | null): {
  title: string;
  body: string;
  contact: string;
} {
  const notJoined =
    'A prefeitura daqui ainda não aderiu ao sistema, então não é possível registrar solicitações por aqui.';
  if (!municipality) {
    return {
      title: 'Sua cidade ainda não usa o Alô Cidadão',
      body: notJoined,
      contact: 'Procure a central de atendimento da prefeitura. Em muitas cidades, o número é 156.',
    };
  }
  const { name, state } = municipality;
  return {
    title: `${name} ainda não usa o Alô Cidadão`,
    body: `Pela sua localização, você está em ${name} — ${state}. ${notJoined}`,
    contact: `Procure a central de atendimento da Prefeitura de ${name}. Em muitas cidades, o número é 156.`,
  };
}
