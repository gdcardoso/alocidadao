import { randomUUID } from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import {
  finishDraftKey,
  parseFinishDraft,
  photoFileName,
  type FinishDraft,
  type FinishDraftKind,
} from './finish-draft';

// Rascunhos da A3/A4 (M04): uma pasta por atividade e tela, com o `draft.json` e as fotos.
// Fora do cache (o Android apaga o cache com pouco espaço) e fora de `drafts/`, que a Nova
// solicitação limpa ao abrir.

const rootDir = () => new Directory(Paths.document, 'finish-drafts');
const draftDir = (workOrderId: string, kind: FinishDraftKind) =>
  new Directory(Paths.document, 'finish-drafts', finishDraftKey(workOrderId, kind));

export interface LoadedFinishDraft {
  note: string | null;
  reason: FinishDraft['reason'];
  /** Caminhos completos das fotos que ainda existem. */
  photos: string[];
}

/** O rascunho guardado, ou `null` sem rascunho (ou com o arquivo estragado). */
export async function loadFinishDraft(
  workOrderId: string,
  kind: FinishDraftKind,
): Promise<LoadedFinishDraft | null> {
  const dir = draftDir(workOrderId, kind);
  const file = new File(dir, 'draft.json');
  if (!file.exists) return null;
  const draft = parseFinishDraft(await file.text());
  if (!draft) return null;
  const photos = draft.photos
    .map((name) => new File(dir, name))
    .filter((photo) => photo.exists)
    .map((photo) => photo.uri);
  return { note: draft.note, reason: draft.reason, photos };
}

/** Grava o rascunho; as fotos já estão na pasta (`keepFinishPhoto`). */
export async function saveFinishDraft(
  workOrderId: string,
  kind: FinishDraftKind,
  draft: LoadedFinishDraft,
): Promise<void> {
  const dir = draftDir(workOrderId, kind);
  dir.create({ intermediates: true, idempotent: true });
  const content: FinishDraft = {
    note: draft.note,
    reason: draft.reason,
    photos: draft.photos.map(photoFileName),
  };
  const file = new File(dir, 'draft.json');
  if (!file.exists) file.create();
  await file.write(JSON.stringify(content));
}

/** Copia a foto da câmera para a pasta do rascunho e devolve o novo caminho. */
export async function keepFinishPhoto(
  workOrderId: string,
  kind: FinishDraftKind,
  uri: string,
): Promise<string> {
  const dir = draftDir(workOrderId, kind);
  dir.create({ intermediates: true, idempotent: true });
  const target = new File(dir, `${randomUUID()}.jpg`);
  await new File(uri).copy(target);
  return target.uri;
}

/** Apaga o rascunho e as fotos dele (enviado, descartado ou sem uso). */
export function clearFinishDraft(workOrderId: string, kind: FinishDraftKind): void {
  const dir = draftDir(workOrderId, kind);
  if (dir.exists) dir.delete();
}

/** Apaga todos os rascunhos (ao sair da conta). */
export function clearAllFinishDrafts(): void {
  const dir = rootDir();
  if (dir.exists) dir.delete();
}
