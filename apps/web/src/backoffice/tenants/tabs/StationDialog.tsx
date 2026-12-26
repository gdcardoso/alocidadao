import {
  DEPARTMENT_NAME_MAX,
  NAME_MIN,
  STATION_DESCRIPTION_MAX,
  type StationRow,
} from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { Dialog, DialogCancelButton } from '../../../ui/Dialog';
import effectStyles from '../../../ui/Effect.module.css';
import fields from '../../../ui/Field.module.css';
import { MissingNote } from '../../../ui/MissingNote';
import { useToast } from '../../../ui/Toast';

export interface StationDialogProps {
  tenantId: string;
  station: StationRow;
  onClose: () => void;
}

/**
 * Edita uma secretaria da prefeitura no backoffice. Só a central tem nome próprio; nas outras o nome
 * vem do catálogo geral (muda na página Secretarias, para todas as prefeituras) e aqui se edita só a
 * descrição desta prefeitura. Ligar secretarias novas é em "Adicionar secretarias".
 */
export function StationDialog({ tenantId, station, onClose }: StationDialogProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  // Nas regulares o nome é o do catálogo (muda na página do catálogo, para todas as prefeituras).
  const nameLocked = station.kind !== 'central';

  const [name, setName] = useState(station.name);
  const [description, setDescription] = useState(station.description ?? '');
  const [nameError, setNameError] = useState<string | null>(null);
  const dirty =
    (!nameLocked && name.trim() !== station.name) ||
    description.trim() !== (station.description ?? '');
  const [generalError, setGeneralError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeUpdateStation(tenantId, station.id, {
          ...(nameLocked ? {} : { name: name.trim() }),
          description: description.trim() || null,
        }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenantId] });
      toast.show('Secretaria atualizada.');
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'department_name_taken') {
        setNameError('Já existe uma secretaria com este nome nesta prefeitura.');
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  const nameMissing = !nameLocked && name.trim().length < NAME_MIN;
  // Nome curto fica em cinza enquanto se digita; âmbar só depois de sair do campo (A123).
  const [leftName, setLeftName] = useState(false);
  const effect = nameLocked
    ? 'Muda só nesta prefeitura; o nome continua o do catálogo.'
    : 'O nome da central muda só nesta prefeitura.';

  return (
    <Dialog
      title={`Editar ${station.name}`}
      subtitle={
        nameLocked
          ? 'Secretaria do catálogo ligada a esta prefeitura.'
          : 'Secretaria central da prefeitura: fica fora do catálogo e sempre ligada.'
      }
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
              {effect}
            </p>
          )}
          <DialogCancelButton disabled={save.isPending} />
          <Button
            size="sm"
            disabled={!dirty || nameMissing || save.isPending}
            aria-describedby={
              nameMissing ? `${id}-missing` : generalError ? undefined : `${id}-effect`
            }
            onClick={() => save.mutate()}
          >
            Salvar
          </Button>
        </>
      }
    >
      {nameLocked ? (
        // Nome do catálogo: texto, não campo (não recebe o foco nem pede preenchimento). Rótulo e
        // valor são lidos em sequência; aria-labelledby não vale num parágrafo.
        <div className={fields.field}>
          <span className={fields.label}>Nome da secretaria</span>
          <p className={fields.readonly}>{station.name}</p>
          <p className={fields.help}>
            O nome vem do catálogo de secretarias e vale para todas as prefeituras. Muda na página
            Secretarias do menu.
          </p>
        </div>
      ) : (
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
            placeholder="Ex.: Atendimento"
            aria-invalid={nameError !== null}
            aria-describedby={[
              `${id}-name-help`,
              nameError ? `${id}-name-error` : null,
              nameMissing ? `${id}-missing` : null,
            ]
              .filter(Boolean)
              .join(' ')}
            onChange={(event) => {
              setName(event.target.value);
              setNameError(null);
              setGeneralError(null);
            }}
            onBlur={(event) => event.target.value.trim() && setLeftName(true)}
          />
          <p id={`${id}-name-help`} className={fields.help}>
            Só o nome, sem “Secretaria de”: o painel mostra “Secretaria: Atendimento”.
          </p>
          {nameError ? (
            <p id={`${id}-name-error`} className={fields.error}>
              {nameError}
            </p>
          ) : null}
          {nameMissing ? (
            <MissingNote
              id={`${id}-missing`}
              text={
                name.trim() === ''
                  ? 'Escreva o nome da secretaria.'
                  : `Escreva pelo menos ${NAME_MIN} letras.`
              }
              quiet={name.trim() === '' || !leftName}
            />
          ) : null}
        </div>
      )}

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-desc`} className={fields.label}>
            Descrição nesta prefeitura
          </label>
          <span className={fields.hint}>opcional</span>
        </div>
        <textarea
          id={`${id}-desc`}
          className={fields.textarea}
          rows={3}
          maxLength={STATION_DESCRIPTION_MAX}
          value={description}
          placeholder="Breve descrição da atuação desta secretaria"
          aria-describedby={`${id}-desc-help`}
          onChange={(event) => {
            setDescription(event.target.value);
            setGeneralError(null);
          }}
        />
        <p id={`${id}-desc-help`} className={fields.help}>
          Vale só para esta prefeitura; a descrição geral fica no catálogo.
        </p>
      </div>
    </Dialog>
  );
}
