import {
  claimNotifications,
  clearPushToken,
  completionPhotoKey,
  finishNotification,
  type ClaimedNotification,
  type Database,
  type NotificationResult,
} from '@alocidadao/db';
import {
  AGENT_PUSH_KINDS,
  CITIZEN_PUSH_KINDS,
  notificationKindSchema,
  type NotificationKind,
} from '@alocidadao/shared';
import { completionEmailMessage, type EmailSender } from '../messaging/email.js';
import { notificationPushMessage } from '../push/message.js';
import type { PushSender } from '../push/types.js';
import type { Storage } from '../storage/s3.js';

export interface NotificationLog {
  info: (obj: object, msg: string) => void;
  warn: (obj: object, msg: string) => void;
  error: (obj: object, msg: string) => void;
}

export interface DispatchDeps {
  /** Banco como app_user: a fila e os tokens só pelas funções SECURITY DEFINER. */
  db: Database;
  push: { android: PushSender; ios: PushSender };
  email: EmailSender;
  log: NotificationLog;
  /** Fotos do serviço (#11). Sem storage, os avisos saem só com o texto. */
  storage?: Pick<Storage, 'presignGet' | 'head' | 'getObject'>;
  /** Espera máxima pela foto do e-mail; padrão `EMAIL_PHOTO_TIMEOUT_MS`. */
  photoTimeoutMs?: number;
}

/** Validade do link da foto na push: o FCM baixa a imagem na entrega. */
export const PUSH_PHOTO_URL_SECONDS = 3600;
/** Limite da foto anexada ao e-mail. */
export const EMAIL_PHOTO_MAX_BYTES = 2 * 1024 * 1024;
/** Espera máxima pelo download da foto do e-mail. */
export const EMAIL_PHOTO_TIMEOUT_MS = 5_000;

/** Motivo de a foto não ir junto; vai no `warn`, sem a chave nem o link. */
type PhotoProblem = 'photo_unavailable' | 'photo_too_large' | 'download_timeout';

class PhotoError extends Error {
  constructor(readonly problem: PhotoProblem) {
    super(problem);
  }
}

/** Só o aviso "aguardando sua confirmação" leva a foto do serviço. */
const carriesPhoto = (kind: NotificationKind, row: ClaimedNotification) =>
  kind === 'request_awaiting_confirmation' && Boolean(row.requestId);

/**
 * Chave da primeira foto publicada, ou `null` sem foto (o aviso sai com o texto, sem `warn`).
 * Erro do banco vira `photo_unavailable`.
 */
async function photoKey(deps: DispatchDeps, row: ClaimedNotification): Promise<string | null> {
  try {
    return await completionPhotoKey(deps.db, row.requestId!);
  } catch {
    throw new PhotoError('photo_unavailable');
  }
}

function warnPhoto(
  deps: DispatchDeps,
  row: ClaimedNotification,
  channel: 'push' | 'email',
  error: unknown,
) {
  const reason = error instanceof PhotoError ? error.problem : 'photo_unavailable';
  // Só o nome do erro: a mensagem pode trazer a chave da foto.
  const cause = error instanceof PhotoError ? undefined : (error as { name?: string })?.name;
  deps.log.warn(
    { notificationId: row.id, channel, reason, ...(cause ? { cause } : {}) },
    'Aviso sem a foto do serviço: segue só com o texto',
  );
}

/** Link temporário da foto para a push (Android). Falha: sem imagem. */
async function pushPhotoUrl(
  deps: DispatchDeps,
  row: ClaimedNotification,
  kind: NotificationKind,
): Promise<string | undefined> {
  const { storage } = deps;
  if (!storage || !carriesPhoto(kind, row)) return undefined;
  try {
    const key = await photoKey(deps, row);
    if (!key) return undefined;
    return await storage.presignGet(key, PUSH_PHOTO_URL_SECONDS);
  } catch (error) {
    warnPhoto(deps, row, 'push', error);
    return undefined;
  }
}

/** Bytes da foto para o anexo do e-mail: até 2 MB, em até 5 s. Falha: sem anexo. */
async function emailPhoto(
  deps: DispatchDeps,
  row: ClaimedNotification,
  kind: NotificationKind,
): Promise<{ bytes: Uint8Array; contentType: string } | undefined> {
  const { storage } = deps;
  if (!storage || !carriesPhoto(kind, row)) return undefined;
  const signal = AbortSignal.timeout(deps.photoTimeoutMs ?? EMAIL_PHOTO_TIMEOUT_MS);
  try {
    const key = await photoKey(deps, row);
    if (!key) return undefined;
    // O prazo vale para o head e para o download: um storage travado não segura o worker.
    const head = await storage.head(key, signal);
    if (!head) throw new PhotoError('photo_unavailable');
    if (head.bytes > EMAIL_PHOTO_MAX_BYTES) throw new PhotoError('photo_too_large');
    const object = await storage.getObject(key, signal);
    if (!object) throw new PhotoError('photo_unavailable');
    // O objeto pode ter mudado entre o head e o download.
    if (object.bytes.length > EMAIL_PHOTO_MAX_BYTES) throw new PhotoError('photo_too_large');
    return object;
  } catch (error) {
    warnPhoto(
      deps,
      row,
      'email',
      signal.aborted && !(error instanceof PhotoError) ? new PhotoError('download_timeout') : error,
    );
    return undefined;
  }
}

/** Lote padrão por rodada do agendador. */
export const DISPATCH_BATCH = 50;
/** Linhas processadas ao mesmo tempo, para não ocupar o pool das requisições. */
export const DISPATCH_CONCURRENCY = 5;

/** Espera antes da tentativa seguinte, pela tentativa que falhou (1ª, 2ª, 3ª e 4ª). */
const RETRY_DELAYS_SECONDS = [60, 300, 1800, 7200];

/** Na 5ª tentativa sem sucesso a linha vai a `failed`. */
const MAX_ATTEMPTS = RETRY_DELAYS_SECONDS.length + 1;

const citizenKinds: readonly NotificationKind[] = CITIZEN_PUSH_KINDS;
const agentKinds: readonly NotificationKind[] = AGENT_PUSH_KINDS;

/** Só os campos de `details` que o texto do push usa, com o tipo conferido. */
function pushTextDetails(
  details: Record<string, unknown> | null,
): { withPhotos?: boolean; routeName?: string; stopCount?: number } | undefined {
  if (!details) return undefined;
  const text: { withPhotos?: boolean; routeName?: string; stopCount?: number } = {};
  if (typeof details.withPhotos === 'boolean') text.withPhotos = details.withPhotos;
  if (typeof details.routeName === 'string') text.routeName = details.routeName;
  if (typeof details.stopCount === 'number') text.stopCount = details.stopCount;
  return Object.keys(text).length > 0 ? text : undefined;
}

const errorText = (error: unknown) => (error instanceof Error ? error.message : String(error));

/** Falha temporária: reagenda pela espera da tentativa ou desiste depois da última. */
function retryOrFail(attempts: number, error: string): NotificationResult {
  if (attempts >= MAX_ATTEMPTS) return { status: 'failed', error };
  const index = Math.min(Math.max(attempts, 1), RETRY_DELAYS_SECONDS.length) - 1;
  return { status: 'retry', retryInSeconds: RETRY_DELAYS_SECONDS[index]!, error };
}

async function sendPush(
  deps: DispatchDeps,
  row: ClaimedNotification,
  kind: NotificationKind,
): Promise<NotificationResult> {
  // Dados escondidos: a solicitação para o cidadão, a atividade para o agente.
  // O roteiro (#13) não tem atividade: leva o id do roteiro e o toque abre a lista do agente.
  const routeId = kind === 'route_assigned' ? row.details?.routeId : undefined;
  let target: { requestId: string } | { workOrderId: string } | { routeId: string };
  if (citizenKinds.includes(kind) && row.requestId) target = { requestId: row.requestId };
  else if (typeof routeId === 'string') target = { routeId };
  else if (agentKinds.includes(kind) && row.workOrderId) target = { workOrderId: row.workOrderId };
  else return { status: 'failed', error: 'not_a_push_kind' };

  // Um envio por token, mesmo que o token apareça em mais de um registro.
  const targets = [...new Map(row.pushTokens.map((t) => [t.token, t])).values()];
  if (targets.length === 0) return { status: 'skipped', error: 'no_device' };

  const imageUrl = await pushPhotoUrl(deps, row, kind);
  const message = {
    ...notificationPushMessage(
      kind,
      row.protocol,
      { tenantId: row.tenantId, ...target },
      pushTextDetails(row.details),
    ),
    // O APNs ignora: no iPhone a imagem exige uma extensão nativa (outro cartão).
    ...(imageUrl ? { imageUrl } : {}),
  };

  let delivered = 0;
  const retries: string[] = [];
  for (const { platform, token } of targets) {
    try {
      const result = await deps.push[platform].send(token, message);
      if (result.kind === 'sent') delivered++;
      else if (result.kind === 'invalid_token') await clearPushToken(deps.db, token);
      else retries.push(`${platform}: ${result.reason}`);
    } catch (error) {
      deps.log.error(
        { notificationId: row.id, platform, kind, error: errorText(error) },
        'Falha no envio do push',
      );
      retries.push(`${platform}: ${errorText(error)}`);
    }
  }

  // Algum aparelho recebeu: a linha está enviada (nova tentativa reenviaria a quem já recebeu);
  // as falhas dos outros ficam só no registro.
  if (delivered > 0) {
    if (carriesPhoto(kind, row)) {
      deps.log.info(
        { notificationId: row.id, channel: 'push', withImage: Boolean(imageUrl) },
        'Aviso de conclusão enviado',
      );
    }
    return { status: 'sent', error: retries.length > 0 ? retries.join('; ') : null };
  }
  if (retries.length > 0) return retryOrFail(row.attempts, retries.join('; '));
  return { status: 'skipped', error: 'invalid_token' };
}

async function sendEmail(
  deps: DispatchDeps,
  row: ClaimedNotification,
  kind: NotificationKind,
): Promise<NotificationResult> {
  // Só a conclusão vai por e-mail.
  if (kind !== 'request_awaiting_confirmation') {
    return { status: 'failed', error: 'not_an_email_kind' };
  }
  if (!row.email) return { status: 'skipped', error: 'no_email' };
  const photo = await emailPhoto(deps, row, kind);
  try {
    await deps.email.send(
      completionEmailMessage(row.email, row.protocol, { requestId: row.requestId, photo }),
    );
    deps.log.info(
      { notificationId: row.id, channel: 'email', withAttachment: Boolean(photo) },
      'Aviso de conclusão enviado',
    );
    return { status: 'sent' };
  } catch (error) {
    deps.log.error(
      { notificationId: row.id, kind, error: errorText(error) },
      'Falha no envio do e-mail',
    );
    return retryOrFail(row.attempts, errorText(error));
  }
}

async function deliver(deps: DispatchDeps, row: ClaimedNotification): Promise<NotificationResult> {
  const parsed = notificationKindSchema.safeParse(row.kind);
  if (!parsed.success) return { status: 'failed', error: 'unknown_kind' };
  return row.channel === 'email'
    ? sendEmail(deps, row, parsed.data)
    : sendPush(deps, row, parsed.data);
}

async function processRow(deps: DispatchDeps, row: ClaimedNotification): Promise<void> {
  let result: NotificationResult;
  try {
    result = await deliver(deps, row);
  } catch (error) {
    deps.log.error(
      { notificationId: row.id, kind: row.kind, error: errorText(error) },
      'Falha no envio do aviso',
    );
    result = retryOrFail(row.attempts, errorText(error));
  }
  try {
    await finishNotification(deps.db, row.id, result);
  } catch (error) {
    deps.log.error(
      { notificationId: row.id, error: errorText(error) },
      'Falha ao gravar o resultado do aviso',
    );
  }
}

/**
 * Pega um lote da fila, envia cada linha e grava o resultado. Uma linha com erro não para as
 * outras; se nem o resultado for gravado, a linha volta sozinha quando a trava da pegada vence.
 * Devolve quantas linhas pegou.
 */
export async function dispatchNotifications(
  deps: DispatchDeps,
  limit = DISPATCH_BATCH,
): Promise<number> {
  const rows = await claimNotifications(deps.db, limit);
  const queue = [...rows];
  const worker = async () => {
    for (let row = queue.shift(); row; row = queue.shift()) await processRow(deps, row);
  };
  await Promise.all(Array.from({ length: Math.min(DISPATCH_CONCURRENCY, rows.length) }, worker));
  return rows.length;
}
