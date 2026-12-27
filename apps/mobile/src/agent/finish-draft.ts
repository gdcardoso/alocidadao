import { impedimentReasonSchema, type ImpedimentReason } from '@alocidadao/shared';

/** Qual tela é o rascunho: A3 (Concluir) ou A4 (Não consigo resolver). */
export type FinishDraftKind = 'complete' | 'impediment';

/**
 * Rascunho da A3/A4 guardado no aparelho (M04): fechar o app ou o Android encerrá-lo não apaga
 * mais o relato e as fotos do serviço. `note: null` é o relato não tocado (vale o preenchido).
 * As fotos vão pelo nome do arquivo, não pelo caminho: no iOS a pasta do app muda nas atualizações.
 */
export interface FinishDraft {
  note: string | null;
  reason: ImpedimentReason | null;
  photos: string[];
}

export const finishDraftKey = (workOrderId: string, kind: FinishDraftKind) =>
  `${workOrderId}-${kind}`;

/** Lê o `draft.json`; conteúdo estragado ou de outra versão vale como sem rascunho. */
export function parseFinishDraft(text: string): FinishDraft | null {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return null;
  }
  if (typeof raw !== 'object' || raw === null) return null;
  const value = raw as Record<string, unknown>;
  const note = typeof value.note === 'string' ? value.note : null;
  const reason = impedimentReasonSchema.safeParse(value.reason);
  const photos = Array.isArray(value.photos)
    ? value.photos.filter(
        (name): name is string => typeof name === 'string' && /^[\w-]+\.jpg$/.test(name),
      )
    : [];
  return { note, reason: reason.success ? reason.data : null, photos };
}

/** Nome do arquivo de uma foto (o fim do caminho). */
export const photoFileName = (uri: string) => uri.slice(uri.lastIndexOf('/') + 1);
