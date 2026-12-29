import {
  CATALOG_NAME_MAX,
  ICON_GROUP_LABELS,
  ICON_GROUPS,
  type ActivityGroup,
  type IconGroup,
} from '@alocidadao/shared';
import { useId, useState } from 'react';
import { Button } from '../../ui/Button';
import { CategorySquare } from '../../ui/CategorySquare';
import { Dialog, DialogCancelButton } from '../../ui/Dialog';
import effectStyles from '../../ui/Effect.module.css';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';
import { catalogErrorMessage } from './activity-errors';
import { activityCountLabel } from './activity-labels';
import { useSaveGroup } from './activity-queries';
import { CATALOG_NAME_MIN, NameField } from './NameField';

export interface GroupDialogProps {
  /** Sem categoria, cria uma nova. */
  group?: ActivityGroup;
  onClose: () => void;
}

function saveEffect(group: ActivityGroup | undefined, recoloring: boolean): string {
  if (!group)
    return 'A categoria só agrupa e filtra atividades aqui no portal; o cidadão e a prefeitura não a veem.';
  if (recoloring && group.activityCount > 0) {
    return `A nova cor vale para o ícone de ${group.activityCount === 1 ? 'a atividade' : `as ${activityCountLabel(group.activityCount)}`} da categoria, no app e no painel.`;
  }
  return 'A categoria só agrupa e filtra atividades aqui no portal.';
}

/** Cria ou edita uma categoria interna (RF-01): nome e a cor dos ícones das atividades. */
export function GroupDialog({ group, onClose }: GroupDialogProps) {
  const id = useId();
  const toast = useToast();
  const save = useSaveGroup();
  const [name, setName] = useState(group?.name ?? '');
  const [iconGroup, setIconGroup] = useState<IconGroup>(group?.iconGroup ?? 'infrastructure');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const trimmed = name.trim();
  const renaming = group !== undefined && trimmed !== group.name;
  const recoloring = group !== undefined && iconGroup !== group.iconGroup;
  const dirty = group ? renaming || recoloring : trimmed !== '';
  const canSave = trimmed.length >= CATALOG_NAME_MIN && (!group || dirty) && !save.isPending;

  function submit() {
    setGeneralError(null);
    save.mutate(
      group
        ? {
            kind: 'update',
            id: group.id,
            body: { ...(renaming ? { name: trimmed } : {}), ...(recoloring ? { iconGroup } : {}) },
          }
        : { kind: 'create', body: { name: trimmed, iconGroup } },
      {
        onSuccess: () => {
          toast.show(group ? 'Categoria interna atualizada.' : 'Categoria interna criada.');
          onClose();
        },
        onError: (error) => {
          const message = catalogErrorMessage(error, 'group');
          if (message.field === 'name') setNameError(message.text);
          else setGeneralError(message.text);
        },
      },
    );
  }

  return (
    <Dialog
      title={group ? 'Editar categoria interna' : 'Nova categoria interna'}
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          {generalError ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {generalError}
            </p>
          ) : (
            <p id={`${id}-effect`} className={effectStyles.effect} aria-live="polite">
              {saveEffect(group, recoloring)}
            </p>
          )}
          <DialogCancelButton disabled={save.isPending} />
          <Button size="sm" disabled={!canSave} onClick={submit}>
            Salvar
          </Button>
        </>
      }
    >
      <NameField
        id={`${id}-name`}
        label="Nome da categoria"
        value={name}
        maxLength={CATALOG_NAME_MAX}
        placeholder="Ex.: Iluminação e Energia"
        error={nameError}
        onChange={(value) => {
          setName(value);
          setNameError(null);
          setGeneralError(null);
        }}
      />
      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-color`} className={fields.label}>
            Cor dos ícones
          </label>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <CategorySquare icon="lightbulb" iconGroup={iconGroup} size={36} />
          <select
            id={`${id}-color`}
            className={fields.select}
            value={iconGroup}
            aria-describedby={`${id}-color-help`}
            onChange={(event) => setIconGroup(event.target.value as IconGroup)}
          >
            {ICON_GROUPS.map((value) => (
              <option key={value} value={value}>
                {ICON_GROUP_LABELS[value]}
              </option>
            ))}
          </select>
        </div>
        <p id={`${id}-color-help`} className={fields.help}>
          As atividades desta categoria usam esta cor no app e no painel.
        </p>
      </div>
    </Dialog>
  );
}
