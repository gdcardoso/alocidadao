import { createHmac, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';

export interface StorageConfig {
  /** Endpoint usado pelo servidor (head etc.). */
  endpoint: string;
  /** Endpoint que o aparelho enxerga; é com ele que as URLs são assinadas. */
  publicEndpoint: string;
  region: string;
  bucket: string;
  accessKeyId: string;
  secretAccessKey: string;
}

export interface Storage {
  presignUpload(key: string): Promise<{ url: string; headers: Record<string, string> }>;
  /** URL assinada de leitura (GET) do objeto, válida por `seconds` segundos. */
  presignGet(key: string, seconds: number): Promise<string>;
  /** Tamanho e tipo do objeto; `signal` corta a espera. Sem o objeto: `null`. */
  head(key: string, signal?: AbortSignal): Promise<{ bytes: number; contentType: string } | null>;
  /**
   * Baixa o objeto inteiro (para anexar ao e-mail). `signal` corta a espera, com cabeçalhos e
   * corpo. Sem o objeto: `null`.
   */
  getObject(
    key: string,
    signal?: AbortSignal,
  ): Promise<{ bytes: Uint8Array; contentType: string } | null>;
}

const isNotFound = (error: unknown) => {
  const e = error as { name?: string; $metadata?: { httpStatusCode?: number } };
  return e.name === 'NotFound' || e.name === 'NoSuchKey' || e.$metadata?.httpStatusCode === 404;
};

const UPLOAD_CONTENT_TYPE = 'image/jpeg';
const UPLOAD_EXPIRES_SECONDS = 600;

export function createStorage(config: StorageConfig): Storage {
  const client = (endpoint: string) =>
    new S3Client({
      endpoint,
      region: config.region,
      forcePathStyle: true,
      credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey },
    });
  // Assinar não faz chamada de rede, então o endpoint público não precisa ser alcançável daqui.
  const signer = client(config.publicEndpoint);
  const server = client(config.endpoint);

  return {
    async presignUpload(key) {
      const url = await getSignedUrl(
        signer,
        new PutObjectCommand({
          Bucket: config.bucket,
          Key: key,
          ContentType: UPLOAD_CONTENT_TYPE,
        }),
        { expiresIn: UPLOAD_EXPIRES_SECONDS },
      );
      return { url, headers: { 'Content-Type': UPLOAD_CONTENT_TYPE } };
    },

    async presignGet(key, seconds) {
      return getSignedUrl(signer, new GetObjectCommand({ Bucket: config.bucket, Key: key }), {
        expiresIn: seconds,
      });
    },

    async head(key, signal) {
      try {
        const out = await server.send(new HeadObjectCommand({ Bucket: config.bucket, Key: key }), {
          abortSignal: signal,
        });
        return { bytes: out.ContentLength ?? 0, contentType: out.ContentType ?? '' };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },

    async getObject(key, signal) {
      try {
        const out = await server.send(new GetObjectCommand({ Bucket: config.bucket, Key: key }), {
          abortSignal: signal,
        });
        if (!out.Body) return null;
        const bytes = await out.Body.transformToByteArray();
        return { bytes, contentType: out.ContentType ?? '' };
      } catch (error) {
        if (isNotFound(error)) return null;
        throw error;
      }
    },
  };
}

export function newPhotoKey(tenantId: string, now: Date = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `${tenantId}/uploads/${yyyy}/${mm}/${randomUUID()}.jpg`;
}

/**
 * Chave da foto de uma transição do painel (#11): `tenants/<tenantId>/transitions/<yyyy>/<mm>/<uuid>.jpg`.
 */
export function newTransitionPhotoKey(tenantId: string, now: Date = new Date()): string {
  const yyyy = now.getUTCFullYear();
  const mm = String(now.getUTCMonth() + 1).padStart(2, '0');
  return `tenants/${tenantId}/transitions/${yyyy}/${mm}/${randomUUID()}.jpg`;
}

const TRANSITION_PHOTO_KEY =
  /^tenants\/([0-9a-f-]{36})\/transitions\/\d{4}\/\d{2}\/[0-9a-f-]{36}\.jpg$/;

/** Diz se a chave é de foto de transição desta prefeitura (gerada por newTransitionPhotoKey). */
export function isTransitionPhotoKey(tenantId: string, key: string): boolean {
  return TRANSITION_PHOTO_KEY.exec(key)?.[1] === tenantId;
}

/** Selo da chave: HMAC de `userId|uuid` com o segredo da API, em 16 dígitos hexadecimais. */
function requestPhotoSeal(secret: string, userId: string, id: string): string {
  return createHmac('sha256', secret).update(`${userId}|${id}`).digest('hex').slice(0, 16);
}

const REQUEST_PHOTO_KEY = /^requests\/\d{4}\/([0-9a-f-]{36})-([0-9a-f]{16})\.jpg$/;

/**
 * Chave da foto de uma solicitação do cidadão: `requests/<yyyy>/<uuid>-<selo>.jpg`. O caminho
 * não traz o id do cidadão (a URL assinada chega ao agente); o selo prova de quem é a foto.
 */
export function newRequestPhotoKey(secret: string, userId: string, now: Date = new Date()): string {
  const id = randomUUID();
  return `requests/${now.getUTCFullYear()}/${id}-${requestPhotoSeal(secret, userId, id)}.jpg`;
}

/** Diz se a chave foi gerada por newRequestPhotoKey para este cidadão. */
export function isOwnRequestPhotoKey(secret: string, userId: string, key: string): boolean {
  const match = REQUEST_PHOTO_KEY.exec(key);
  if (!match) return false;
  const expected = Buffer.from(requestPhotoSeal(secret, userId, match[1]!));
  const given = Buffer.from(match[2]!);
  return given.length === expected.length && timingSafeEqual(given, expected);
}
