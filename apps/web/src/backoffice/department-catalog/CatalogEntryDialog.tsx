import {
  DEPARTMENT_NAME_MAX,
  NAME_MIN,
  STATION_DESCRIPTION_MAX,
  type CatalogEntry,
} from '@alocidadao/shared';
import { useId, useState } from 'react';
import { Button } from '../../ui/Button';
import { Dialog, DialogCancelButton } from '../../ui/Dialog';
import effectStyles from '../../ui/Effect.module.css';
import fields from '../../ui/Field.module.css';
import { MissingNote } from '../../ui/MissingNote';
import { useToast } from '../../ui/Toast';
import { catalogErrorMessage } from './catalog-errors';
import { tenantCountLabel } from './catalog-labels';
import { useSaveCatalogEntry } from './catalog-queries';

export interface CatalogEntryDialogProps {
  /** Sem entrada, cria uma nova. */
  entry?: CatalogEntry;
  onClose: () => void;
}

/** O que salvar faz, lido antes de confirmar (o nome vale para todas as prefeituras que usam). */
function saveEffect(entry: CatalogEntry | undefined, renaming: boolean): string {
  if (!entry)
    return 'A secretaria entra no catálogo e pode ser escolhida para qualquer prefeitura.';
  if (!renaming) return 'A descrição geral muda só no catálogo; cada prefeitura mantém a sua.';
  if (entry.tenantCount === 0) return 'Nenhuma prefeitura usa esta secretaria ainda.';
  return `O novo nome vale para ${entry.tenantCount === 1 ? 'a prefeitura que usa' : `as ${tenantCountLabel(entry.tenantCount)} que usam`} esta secretaria.`;
}

/** Cria ou edita uma secretaria do catálogo geral (só o Admin da equipe Alô Cidadão). */
export function CatalogEntryDialog({ entry, onClose }: CatalogEntryDialogProps) {
  const toast = useToast();
  const id = useId();
  const save = useSaveCatalogEntry();
  const [name, setName] = useState(entry?.name ?? '');
  const [description, setDescription] = useState(entry?.description ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const trimmedName = name.trim();
  const trimmedDescription = description.trim();
  const renaming = entry !== undefined && trimmedName !== entry.name;
  const describing = entry !== undefined && trimmedDescription !== (entry.description ?? '');
  const dirty = entry ? renaming || describing : trimmedName !== '' || trimmedDescription !== '';
  const tooShort = trimmedName.length < NAME_MIN;
  // Nome curto fica em cinza enquanto se digita; âmbar só depois de sair do campo (A123).
  const [leftName, setLeftName] = useState(false);
  const canSave = !tooShort && (entry === undefined || dirty) && !save.isPending;

  function submit() {
    setGeneralError(null);
    save.mutate(
      entry
        ? {
            kind: 'update',
            id: entry.id,
            body: {
              ...(renaming ? { name: trimmedName } : {}),
              ...(describing ? { description: trimmedDescription || null } : {}),
            },
          }
        : {
            kind: 'create',
            body: { name: trimmedName, description: trimmedDescription || null },
          },
      {
        onSuccess: () => {
          toast.show(
            entry ? 'Secretaria atualizada no catálogo.' : 'Secretaria criada no catálogo.',
          );
          onClose();
        },
        onError: (error) => {
          const message = catalogErrorMessage(error, entry);
          if (message.field === 'name') setNameError(message.text);
          else setGeneralError(message.text);
        },
      },
    );
  }

  return (
    <Dialog
      title={entry ? 'Editar secretaria do catálogo' : 'Nova secretaria no catálogo'}
      subtitle="O catálogo é a lista de secretarias que a equipe Alô Cidadão escolhe para cada prefeitura."
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          {generalError ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {generalError}
            </p>
          ) : (
            // Muda enquanto se digita o nome: anunciado sem interromper.
            <p id={`${id}-effect`} className={effectStyles.effect} aria-live="polite">
              {saveEffect(entry, renaming)}
            </p>
          )}
          <DialogCancelButton disabled={save.isPending} />
          <Button
            size="sm"
            disabled={!canSave}
            aria-describedby={
              [tooShort ? `${id}-missing` : null, generalError ? null : `${id}-effect`]
                .filter(Boolean)
                .join(' ') || undefined
            }
            onClick={submit}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-name`} className={fields.label}>
            Nome da secretaria
          </label>
          <span className={fields.hint}>obrigatório</span>
        </div>
        <input
          id={`${id}-name`}
          className={fields.input}
          value={name}
          maxLength={DEPARTMENT_NAME_MAX}
          placeholder="Ex.: Obras"
          aria-invalid={nameError !== null}
          aria-describedby={nameError ? `${id}-name-help ${id}-name-error` : `${id}-name-help`}
          onChange={(event) => {
            setName(event.target.value);
            setNameError(null);
            setGeneralError(null);
          }}
          onBlur={(event) => event.target.value.trim() && setLeftName(true)}
        />
        <p id={`${id}-name-help`} className={fields.help}>
          Só o nome da área, sem “Secretaria de”: o painel mostra “Secretaria: Obras”.
        </p>
        {nameError ? (
          <p id={`${id}-name-error`} className={fields.error}>
            {nameError}
          </p>
        ) : null}
        {tooShort ? (
          <MissingNote
            id={`${id}-missing`}
            text={
              trimmedName === ''
                ? 'Escreva o nome da secretaria.'
                : `Escreva pelo menos ${NAME_MIN} letras.`
            }
            quiet={trimmedName === '' || !leftName}
          />
        ) : null}
      </div>

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-desc`} className={fields.label}>
            Descrição geral
          </label>
          <span className={fields.hint}>opcional</span>
        </div>
        <textarea
          id={`${id}-desc`}
          className={fields.textarea}
          rows={3}
          maxLength={STATION_DESCRIPTION_MAX}
          value={description}
          aria-describedby={`${id}-desc-help`}
          onChange={(event) => {
            setDescription(event.target.value);
            setGeneralError(null);
          }}
        />
        <p id={`${id}-desc-help`} className={fields.help}>
          Ajuda a equipe a escolher. Cada prefeitura pode ter a sua própria descrição.
        </p>
      </div>
    </Dialog>
  );
}
