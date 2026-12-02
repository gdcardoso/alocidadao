import { WORKFLOW_STEP_TYPE_LABELS } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';

export interface MigrateInstancesDialogProps {
  tenantId: string;
  workflowId: string;
  fromVersionId: string;
  onClose: () => void;
}

/** Migração explícita etapa-a-etapa de ocorrências ativas em versão arquivada para a publicada. */
export function MigrateInstancesDialog({
  tenantId,
  workflowId,
  fromVersionId,
  onClose,
}: MigrateInstancesDialogProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const toast = useToast();

  const detailQuery = useQuery({
    queryKey: ['backoffice', 'workflow', tenantId, workflowId],
    queryFn: () => session.withAuth(() => api.backofficeWorkflow(tenantId, workflowId)),
  });

  const activeStepsQuery = useQuery({
    queryKey: ['backoffice', 'workflow-active-steps', tenantId, workflowId, fromVersionId],
    queryFn: () =>
      session.withAuth(() =>
        api.backofficeWorkflowVersionActiveSteps(tenantId, workflowId, fromVersionId),
      ),
  });

  const publishedVersion = useMemo(
    () => detailQuery.data?.versions.find((v) => v.status === 'published'),
    [detailQuery.data],
  );
  const sourceSteps = useMemo(() => activeStepsQuery.data?.steps ?? [], [activeStepsQuery.data]);
  const targetSteps = useMemo(() => publishedVersion?.steps ?? [], [publishedVersion]);

  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const effectiveMapping = useMemo(() => {
    const map: Record<string, string> = {};
    for (const src of sourceSteps) {
      if (overrides[src.stepId]) {
        map[src.stepId] = overrides[src.stepId]!;
      } else {
        const sameKey = targetSteps.find((t) => t.key === src.stepKey);
        if (sameKey) map[src.stepId] = sameKey.id;
      }
    }
    return map;
  }, [sourceSteps, targetSteps, overrides]);

  const allMapped =
    Boolean(publishedVersion) &&
    sourceSteps.length > 0 &&
    sourceSteps.every((src) => Boolean(effectiveMapping[src.stepId]));

  const migrate = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeMigrateWorkflowInstances(tenantId, workflowId, {
          fromVersionId,
          toVersionId: publishedVersion!.id,
          stepMapping: effectiveMapping,
        }),
      ),
    onSuccess: async (res) => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenantId] }),
        queryClient.invalidateQueries({
          queryKey: ['backoffice', 'workflow', tenantId, workflowId],
        }),
      ]);
      toast.show(
        res.migratedCount === 1
          ? '1 ocorrência migrada para a versão publicada.'
          : `${res.migratedCount} ocorrências migradas para a versão publicada.`,
      );
      onClose();
    },
    onError: (error) => setErrorMsg(generalErrorMessage(error)),
  });

  return (
    <Dialog
      title="Migrar ocorrências para a versão publicada"
      subtitle={
        activeStepsQuery.data && publishedVersion
          ? `De v${activeStepsQuery.data.versionNumber} (${activeStepsQuery.data.totalActive} ativas) para v${publishedVersion.versionNumber}`
          : undefined
      }
      onClose={onClose}
      footer={
        <>
          {errorMsg ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {errorMsg}
            </p>
          ) : null}
          <Button variant="secondary" size="sm" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            size="sm"
            disabled={!allMapped || migrate.isPending}
            onClick={() => migrate.mutate()}
          >
            Migrar agora
          </Button>
        </>
      }
    >
      {!publishedVersion ? (
        <p role="alert">Publique uma versão antes de migrar ocorrências arquivadas.</p>
      ) : sourceSteps.length === 0 ? (
        <p>Não há ocorrências ativas nesta versão arquivada.</p>
      ) : (
        <>
          <p className={fields.help}>
            Associe cada etapa com ocorrências ativas na versão antiga à etapa correspondente na
            versão publicada. Se o destino não for uma etapa de campo, atividades em andamento serão
            canceladas automaticamente.
          </p>
          {sourceSteps.map((src) => (
            <div key={src.stepId} className={fields.field}>
              <div className={fields.labelRow}>
                <label htmlFor={`mig-${src.stepId}`} className={fields.label}>
                  {src.stepName} ({src.activeCount}{' '}
                  {src.activeCount === 1 ? 'ocorrência' : 'ocorrências'})
                </label>
                <span className={fields.hint}>{WORKFLOW_STEP_TYPE_LABELS[src.stepType]}</span>
              </div>
              <select
                id={`mig-${src.stepId}`}
                className={fields.select}
                value={effectiveMapping[src.stepId] ?? ''}
                onChange={(e) =>
                  setOverrides((prev) => ({ ...prev, [src.stepId]: e.target.value }))
                }
              >
                <option value="">Selecione a etapa destino…</option>
                {targetSteps.map((target) => (
                  <option key={target.id} value={target.id}>
                    {target.name} ({WORKFLOW_STEP_TYPE_LABELS[target.stepType]}
                    {target.departmentName ? ` · ${target.departmentName}` : ''})
                  </option>
                ))}
              </select>
            </div>
          ))}
        </>
      )}
    </Dialog>
  );
}
