import { Paths } from 'expo-file-system';

/** Espaço livre no aparelho, em bytes; `null` quando não deu para ler. */
export function availableDiskBytes(): number | null {
  try {
    return Paths.availableDiskSpace;
  } catch {
    return null;
  }
}
