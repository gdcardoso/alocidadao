import { ImagePlus, RotateCcw, X } from 'lucide-react';
import { useEffect, useId, useRef, type Dispatch, type SetStateAction } from 'react';
import { api } from '../api';
import { useSession } from '../session/SessionProvider';
import { usePanel } from '../shell/use-panel';
import { Button } from '../ui/Button';
import fields from '../ui/Field.module.css';
import { MissingNote } from '../ui/MissingNote';
import {
  compressPhoto,
  PHOTO_ACCEPT,
  PHOTO_FAILED,
  PHOTO_MAX_COUNT,
  putPhoto,
  type PhotoItem,
} from './photo-upload';
import styles from './PhotoPicker.module.css';

let nextId = 0;

/**
 * Anexar fotos a uma transição (#11): cada foto é comprimida e sobe direto ao armazenamento ao
 * ser escolhida, com progresso, erro e "Tentar de novo". O diálogo guarda a lista (`items`) e
 * envia só as chaves das fotos que chegaram.
 */
export function PhotoPicker({
  items,
  onItemsChange,
  required,
  missing,
}: {
  items: readonly PhotoItem[];
  onItemsChange: Dispatch<SetStateAction<PhotoItem[]>>;
  required: boolean;
  missing?: { id: string; text: string | null };
}) {
  const { tenantId } = usePanel();
  const { session } = useSession();
  const id = useId();
  const input = useRef<HTMLInputElement>(null);
  // As prévias (objectURL) saem da memória quando o diálogo fecha.
  const latest = useRef(items);
  useEffect(() => {
    latest.current = items;
  });
  useEffect(
    () => () => {
      for (const item of latest.current) URL.revokeObjectURL(item.previewUrl);
    },
    [],
  );
  const update = (itemId: string, patch: Partial<PhotoItem>) =>
    onItemsChange((current) =>
      current.map((item) => (item.id === itemId ? { ...item, ...patch } : item)),
    );

  async function upload(item: PhotoItem) {
    update(item.id, { status: 'uploading', progress: 0, key: null });
    try {
      const blob = await compressPhoto(item.file);
      const target = await session.withAuth(() => api.panelUpload(tenantId));
      await putPhoto(target, blob, (progress) => update(item.id, { progress }));
      update(item.id, { status: 'done', progress: 1, key: target.key });
    } catch {
      update(item.id, { status: 'error' });
    }
  }

  function choose(files: FileList | null) {
    const room = PHOTO_MAX_COUNT - items.length;
    const added = [...(files ?? [])].slice(0, Math.max(0, room)).map((file): PhotoItem => ({
      id: `photo-${(nextId += 1)}`,
      file,
      previewUrl: URL.createObjectURL(file),
      status: 'uploading',
      progress: 0,
      key: null,
    }));
    if (input.current) input.current.value = '';
    if (added.length === 0) return;
    onItemsChange((current) => [...current, ...added]);
    for (const item of added) void upload(item);
  }

  function remove(item: PhotoItem) {
    URL.revokeObjectURL(item.previewUrl);
    onItemsChange((current) => current.filter((other) => other.id !== item.id));
    // O botão some: o foco vai para "Anexar foto".
    input.current?.focus();
  }

  const full = items.length >= PHOTO_MAX_COUNT;
  const helpId = `${id}-help`;

  return (
    <div className={fields.field}>
      <div className={fields.labelRow}>
        <span className={fields.label} id={`${id}-label`}>
          Fotos
        </span>
        <span className={fields.hint}>{required ? 'obrigatório' : 'opcional'}</span>
      </div>
      {items.length > 0 ? (
        <ul className={styles.list} aria-labelledby={`${id}-label`}>
          {items.map((item, index) => {
            const name = `Foto ${index + 1}`;
            return (
              <li key={item.id} className={styles.item}>
                <img src={item.previewUrl} alt={name} className={styles.thumb} />
                <div className={styles.body}>
                  {item.status === 'uploading' ? (
                    <progress
                      className={styles.progress}
                      max={1}
                      value={item.progress}
                      aria-label={`Enviando ${name.toLowerCase()}`}
                    />
                  ) : null}
                  {item.status === 'done' ? (
                    <span className={styles.done} role="status">
                      Enviada
                    </span>
                  ) : null}
                  {item.status === 'error' ? (
                    <>
                      <span className={styles.error} role="alert">
                        Não foi possível enviar a {name.toLowerCase()}.
                      </span>
                      <Button
                        size="sm"
                        variant="secondary"
                        icon={<RotateCcw aria-hidden="true" />}
                        onClick={() => void upload(item)}
                      >
                        Tentar de novo
                      </Button>
                    </>
                  ) : null}
                </div>
                <button
                  type="button"
                  className={styles.remove}
                  aria-label={`Remover ${name.toLowerCase()}`}
                  onClick={() => remove(item)}
                >
                  <X size={16} aria-hidden="true" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <input
        ref={input}
        id={`${id}-input`}
        type="file"
        accept={PHOTO_ACCEPT}
        multiple
        className={styles.input}
        disabled={full}
        aria-describedby={missing?.text ? `${helpId} ${missing.id}` : helpId}
        onChange={(event) => choose(event.target.files)}
      />
      <label htmlFor={`${id}-input`} className={styles.pick} aria-disabled={full || undefined}>
        <ImagePlus size={18} aria-hidden="true" />
        Anexar foto
      </label>
      <p id={helpId} className={fields.hint}>
        {full
          ? `Limite de ${PHOTO_MAX_COUNT} fotos.`
          : `Até ${PHOTO_MAX_COUNT} fotos, em JPEG, PNG ou WebP. Ficam no histórico da ocorrência; o cidadão não vê.`}
      </p>
      {missing?.text ? (
        // Sem foto ou enviando: o próximo passo, em cinza; o âmbar fica para a foto que falhou.
        <MissingNote id={missing.id} text={missing.text} quiet={missing.text !== PHOTO_FAILED} />
      ) : null}
    </div>
  );
}
