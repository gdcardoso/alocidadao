import { Directory, File, Paths } from 'expo-file-system';
import { AGENT_PHOTOS_DIR, type PhotoFiles } from './photo-cache';

// Arquivos das fotos do cidadão guardadas: `Paths.document/agent-photos/<woId>/<photoId>.jpg`.
// Fora do cache do sistema, que o Android esvazia quando falta espaço. O caminho absoluto é
// montado na hora (`Paths.document` pode mudar numa atualização do app no iOS).

const root = () => new Directory(Paths.document, AGENT_PHOTOS_DIR);
/** `path` é `<pasta>/<arquivo>` (`photoPath`). */
const fileAt = (path: string) => new File(root(), ...path.split('/'));

/** Apaga sem deixar a exceção subir: a limpeza não pode parar no primeiro arquivo preso. */
function quietDelete(item: File | Directory): void {
  try {
    if (item.exists) item.delete();
  } catch (error) {
    console.warn('Falha ao apagar foto guardada', item.uri, error);
  }
}

export const nativePhotoFiles: PhotoFiles = {
  async download(url, path) {
    const target = fileAt(path);
    target.parentDirectory.create({ intermediates: true, idempotent: true });
    // Um arquivo pela metade, de uma vez anterior, não pode ficar no lugar da foto.
    quietDelete(target);
    try {
      // Status HTTP fora de 2xx rejeita (`UnableToDownload`).
      const file = await File.downloadFileAsync(url, target);
      if (!file.exists || file.size === 0) throw new Error('photo_download_empty');
      return { bytes: file.size };
    } catch (error) {
      // No Android, a falha no meio do download pode deixar o arquivo parcial.
      quietDelete(target);
      throw error;
    }
  },
  exists(path) {
    return fileAt(path).exists;
  },
  uri(path) {
    return fileAt(path).uri;
  },
  deleteFile(path) {
    quietDelete(fileAt(path));
  },
  deleteFolder(folder) {
    quietDelete(new Directory(root(), folder));
  },
  listFolders() {
    const dir = root();
    if (!dir.exists) return [];
    return dir
      .list()
      .filter((item): item is Directory => item instanceof Directory)
      .map((item) => item.name);
  },
};

/** Apaga a pasta de todas as fotos guardadas (saída da conta). */
export function deleteAllAgentPhotos(): void {
  quietDelete(root());
}
