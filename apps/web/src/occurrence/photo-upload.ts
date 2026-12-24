// Fotos das transições do painel (#11): compressão no navegador e envio direto ao armazenamento.

/** Lado maior da foto depois da compressão. */
export const PHOTO_MAX_SIDE = 1600;
/** Qualidade do JPEG. */
export const PHOTO_QUALITY = 0.8;
/** Fotos por transição (o mesmo limite da API). */
export const PHOTO_MAX_COUNT = 5;
/** Espera máxima pelo envio de uma foto. */
export const PHOTO_UPLOAD_TIMEOUT_MS = 60_000;
/**
 * Formatos que o navegador consegue reduzir no canvas. HEIC fica de fora (o Chrome e o Firefox
 * não decodificam); no iPhone, o Safari entrega o HEIC já convertido em JPEG.
 */
export const PHOTO_ACCEPT = 'image/jpeg,image/png,image/webp';

/** Tamanho que cabe em `max` mantendo a proporção; foto menor fica como está. */
export function fitWithin(width: number, height: number, max = PHOTO_MAX_SIDE) {
  const scale = Math.min(1, max / Math.max(width, height));
  return { width: Math.round(width * scale), height: Math.round(height * scale) };
}

/** Reduz a foto para no máximo 1.600 px no lado maior, em JPEG 80%. */
export async function compressPhoto(file: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('canvas_unavailable');
    context.drawImage(bitmap, 0, 0, width, height);
    return await new Promise<Blob>((resolve, reject) =>
      canvas.toBlob(
        (blob) => (blob ? resolve(blob) : reject(new Error('compress_failed'))),
        'image/jpeg',
        PHOTO_QUALITY,
      ),
    );
  } finally {
    bitmap.close();
  }
}

/** Foto escolhida no diálogo de transição e o estado do envio. */
export interface PhotoItem {
  id: string;
  file: File;
  previewUrl: string;
  status: 'uploading' | 'done' | 'error';
  progress: number;
  key: string | null;
}

/** Chaves das fotos enviadas, e se ainda há envio em curso ou com erro. */
export function photoState(items: readonly PhotoItem[]) {
  return {
    keys: items.flatMap((item) => (item.status === 'done' && item.key ? [item.key] : [])),
    uploading: items.some((item) => item.status === 'uploading'),
    failed: items.some((item) => item.status === 'error'),
  };
}

export const PHOTO_MISSING = 'Anexe ao menos uma foto.';
export const PHOTO_UPLOADING = 'Espere as fotos terminarem de enviar.';
export const PHOTO_FAILED = 'Envie de novo ou remova a foto que falhou.';

/** O que falta nas fotos para confirmar a transição; `null` quando dá. */
export function photoMissing(
  required: boolean,
  photos: ReturnType<typeof photoState>,
): string | null {
  if (photos.uploading) return PHOTO_UPLOADING;
  if (photos.failed) return PHOTO_FAILED;
  if (required && photos.keys.length === 0) return PHOTO_MISSING;
  return null;
}

/** PUT no link pré-assinado, com o progresso de 0 a 1 (o `fetch` não informa o envio). */
export function putPhoto(
  target: { url: string; headers: Record<string, string> },
  blob: Blob,
  onProgress: (fraction: number) => void,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('PUT', target.url);
    // Rede travada não deixa a foto em "enviando" para sempre.
    xhr.timeout = PHOTO_UPLOAD_TIMEOUT_MS;
    xhr.addEventListener('timeout', () => reject(new Error('upload_timeout')));
    for (const [name, value] of Object.entries(target.headers)) xhr.setRequestHeader(name, value);
    xhr.upload.addEventListener('progress', (event) => {
      if (event.lengthComputable) onProgress(event.loaded / event.total);
    });
    xhr.addEventListener('load', () =>
      xhr.status >= 200 && xhr.status < 300
        ? resolve()
        : reject(new Error(`upload_failed_${xhr.status}`)),
    );
    xhr.addEventListener('error', () => reject(new Error('upload_network')));
    xhr.send(blob);
  });
}
