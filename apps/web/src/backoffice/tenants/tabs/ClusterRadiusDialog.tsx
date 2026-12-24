import { CLUSTER_RADIUS_MAX_M, type CategoryRow } from '@alocidadao/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useId, useRef, useState } from 'react';
import { api } from '../../../api';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Button } from '../../../ui/Button';
import { Dialog, DialogCancelButton } from '../../../ui/Dialog';
import effectStyles from '../../../ui/Effect.module.css';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import { clusterRadiusError } from './cluster-radius';
import styles from './ParametersTab.module.css';

export interface ClusterRadiusDialogProps {
  tenantId: string;
  category: CategoryRow;
  onClose: () => void;
}

/** Edita o raio de duplicidade de uma categoria da prefeitura (só o Admin da plataforma; #12). */
export function ClusterRadiusDialog({ tenantId, category, onClose }: ClusterRadiusDialogProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();
  const id = useId();
  const [value, setValue] = useState(String(category.clusterRadiusM));
  const [touched, setTouched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const fieldError = clusterRadiusError(value);
  const dirty = value.trim() !== String(category.clusterRadiusM);
  const showError = touched && fieldError !== null;

  const save = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeUpdateCategoryClusterRadius(tenantId, category.id, {
          clusterRadiusM: Number(value),
        }),
      ),
    onSuccess: async (updated) => {
      await queryClient.invalidateQueries({
        queryKey: ['backoffice', 'tenant', tenantId, 'categories'],
      });
      toast.show(`${updated.name}: raio de ${updated.clusterRadiusM} m.`);
      onClose();
    },
    onError: (error) => setGeneralError(generalErrorMessage(error)),
  });

  const effect = fieldError
    ? 'Relatos desta categoria dentro do raio são sugeridos como a mesma ocorrência.'
    : `Relatos novos a até ${Number(value)} m de uma ocorrência aberta de ${category.name} passam a ser sugeridos como a mesma ocorrência.`;

  return (
    <Dialog
      title={`Raio de ${category.name}`}
      subtitle="Vale só nesta prefeitura. O gestor continua decidindo cada junção na triagem."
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
            disabled={!dirty || save.isPending}
            aria-describedby={generalError ? undefined : `${id}-effect`}
            onClick={() => {
              setTouched(true);
              // Valor inválido: o foco vai ao campo, que anuncia o erro (aria-describedby).
              if (fieldError === null) save.mutate();
              else inputRef.current?.focus();
            }}
          >
            Salvar
          </Button>
        </>
      }
    >
      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-radius`} className={fields.label}>
            Raio para juntar relatos
          </label>
          <span id={`${id}-range`} className={fields.hint}>
            de 1 a {CLUSTER_RADIUS_MAX_M} m
          </span>
        </div>
        <div className={styles.withUnit}>
          <input
            ref={inputRef}
            id={`${id}-radius`}
            type="number"
            inputMode="numeric"
            min={1}
            max={CLUSTER_RADIUS_MAX_M}
            step={1}
            className={fields.input}
            value={value}
            aria-invalid={showError}
            aria-describedby={`${id}-range ${showError ? `${id}-radius-error` : `${id}-radius-help`}`}
            onBlur={() => setTouched(true)}
            onChange={(event) => {
              setValue(event.target.value);
              setGeneralError(null);
            }}
          />
          <span className={styles.unit} aria-hidden="true">
            metros
          </span>
        </div>
        {showError ? (
          <p id={`${id}-radius-error`} className={fields.error}>
            {fieldError}
          </p>
        ) : (
          <p id={`${id}-radius-help`} className={fields.help}>
            Hoje: {category.clusterRadiusM} m.
          </p>
        )}
      </div>
    </Dialog>
  );
}
