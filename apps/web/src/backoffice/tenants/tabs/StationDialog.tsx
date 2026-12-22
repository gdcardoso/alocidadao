import {
  DEPARTMENT_NAME_MAX,
  NAME_MIN,
  STATION_DESCRIPTION_MAX,
  type DepartmentKind,
  type StationRow,
} from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useState } from 'react';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { Dialog } from '../../../ui/Dialog';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';

export interface StationDialogProps {
  tenantId: string;
  station?: StationRow;
  onClose: () => void;
}

/** Cria ou edita um posto (department) da prefeitura no backoffice. */
export function StationDialog({ tenantId, station, onClose }: StationDialogProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const editing = station !== undefined;

  const [name, setName] = useState(station?.name ?? '');
  const [description, setDescription] = useState(station?.description ?? '');
  const [kind, setKind] = useState<DepartmentKind>(station?.kind ?? 'regular');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const save = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        station
          ? api.backofficeUpdateStation(tenantId, station.id, {
              name: name.trim(),
              description: description.trim() || null,
              ...(kind !== station.kind ? { kind } : {}),
            })
          : api.backofficeCreateStation(tenantId, {
              name: name.trim(),
              description: description.trim() || null,
              kind,
            }),
      ),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenantId] });
      toast.show(editing ? 'Secretaria atualizada.' : 'Secretaria criada.');
      onClose();
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'department_name_taken') {
        setNameError('Já existe uma secretaria com este nome nesta prefeitura.');
      } else if (code === 'cannot_promote_inactive_station') {
        setGeneralError('Reative a secretaria antes de torná-la secretaria central.');
      } else if (code === 'last_central_station') {
        setGeneralError('Promova outra secretaria a central antes de alterar esta.');
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  const canPromoteCentral = !editing || (station.kind !== 'central' && station.active);

  return (
    <Dialog
      title={editing ? 'Editar secretaria' : 'Nova secretaria'}
      subtitle="Secretarias são as unidades responsáveis pelas atividades (ex.: Obras, Meio Ambiente ou a central de atendimento) e participam dos workflows."
      onClose={onClose}
      footer={
        <>
          {generalError ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {generalError}
            </p>
          ) : null}
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            size="sm"
            disabled={name.trim().length < NAME_MIN || save.isPending}
            onClick={() => save.mutate()}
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
          }}
        />
        <p id={`${id}-name-help`} className={fields.help}>
          Só o nome da área, sem “Secretaria de”: o painel mostra “Secretaria: Obras”.
        </p>
        {nameError ? (
          <p id={`${id}-name-error`} className={fields.error}>
            {nameError}
          </p>
        ) : null}
      </div>

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-desc`} className={fields.label}>
            Descrição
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
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>

      {canPromoteCentral ? (
        <div className={fields.field}>
          <label className={fields.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={kind === 'central'}
              onChange={(event) => setKind(event.target.checked ? 'central' : 'regular')}
            />
            Definir como secretaria central da prefeitura
          </label>
          <p className={fields.help}>
            Cada prefeitura tem uma única secretaria central (ex.: Prefeitura ou Central 156). Ao
            marcar esta opção, a secretaria central anterior passa a ser uma secretaria comum.
          </p>
        </div>
      ) : null}
    </Dialog>
  );
}
