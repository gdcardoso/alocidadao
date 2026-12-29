import {
  linkUrlSchema,
  LINK_URL_MAX,
  type TenantActivitiesResponse,
  type TenantActivity,
  type TenantActivityUpdateBody,
} from '@alocidadao/shared';
import { useId, useState } from 'react';
import { Button } from '../../../ui/Button';
import { Dialog, DialogCancelButton } from '../../../ui/Dialog';
import effectStyles from '../../../ui/Effect.module.css';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import { parseDeadline } from './release-state';
import { tenantActivityErrorMessage, useUpdateTenantActivity } from './tenant-activities';

export interface EditReleaseDialogProps {
  tenantId: string;
  release: TenantActivity;
  data: TenantActivitiesResponse;
  onClose: () => void;
}

/** Ajustes da liberação só desta prefeitura (RF-23, RF-24): secretaria, prazo, workflow e links. */
export function EditReleaseDialog({ tenantId, release, data, onClose }: EditReleaseDialogProps) {
  const id = useId();
  const toast = useToast();
  const update = useUpdateTenantActivity(tenantId);
  const [departmentId, setDepartmentId] = useState(release.departmentId);
  const [deadline, setDeadline] = useState(String(release.deadlineDays));
  const [workflowId, setWorkflowId] = useState(release.workflowId ?? '');
  const initialUrls = Object.fromEntries(
    release.links.map((link) => [link.fieldId, link.url ?? '']),
  );
  const [urls, setUrls] = useState<Record<string, string>>(initialUrls);
  const [error, setError] = useState<string | null>(null);

  const deadlineDays = parseDeadline(deadline);
  const urlErrors = Object.fromEntries(
    Object.entries(urls).map(([fieldId, url]) => [
      fieldId,
      url.trim() !== '' && !linkUrlSchema.safeParse(url.trim()).success,
    ]),
  );
  const urlsChanged = release.links.some(
    (link) => (urls[link.fieldId] ?? '').trim() !== (link.url ?? ''),
  );
  const body: TenantActivityUpdateBody = {
    ...(departmentId !== release.departmentId ? { departmentId } : {}),
    ...(deadlineDays !== null && deadlineDays !== release.deadlineDays ? { deadlineDays } : {}),
    ...((workflowId || null) !== release.workflowId ? { workflowId: workflowId || null } : {}),
    ...(urlsChanged
      ? {
          linkUrls: Object.fromEntries(
            Object.entries(urls)
              .map(([fieldId, url]) => [fieldId, url.trim()] as const)
              .filter(([, url]) => url !== ''),
          ),
        }
      : {}),
  };
  const dirty = Object.keys(body).length > 0;
  const invalid = deadlineDays === null || Object.values(urlErrors).some(Boolean);
  const nonDefaultWorkflows = data.workflows.filter((workflow) => !workflow.isDefault);
  const defaultName = data.workflows.find((workflow) => workflow.isDefault)?.name;

  function submit() {
    setError(null);
    update.mutate(
      { categoryId: release.categoryId, body },
      {
        onSuccess: () => {
          toast.show(`${release.name}: liberação atualizada.`);
          onClose();
        },
        onError: (failure) => setError(tenantActivityErrorMessage(failure, data)),
      },
    );
  }

  return (
    <Dialog
      title={`Liberação de ${release.name}`}
      subtitle="Vale só para esta prefeitura."
      onClose={onClose}
      dirty={dirty}
      footer={
        <>
          {error ? (
            <p className={`${fields.error} ${fields.footerError}`} role="alert">
              {error}
            </p>
          ) : (
            <p className={effectStyles.effect} aria-live="polite">
              {release.openRequestCount > 0
                ? 'As solicitações já abertas continuam com a secretaria, o prazo e o workflow de antes.'
                : 'Vale para as próximas solicitações.'}
            </p>
          )}
          <DialogCancelButton disabled={update.isPending} />
          <Button size="sm" disabled={!dirty || invalid || update.isPending} onClick={submit}>
            Salvar
          </Button>
        </>
      }
    >
      <div className={fields.field}>
        <label htmlFor={`${id}-dept`} className={fields.label}>
          Secretaria
        </label>
        <select
          id={`${id}-dept`}
          className={fields.select}
          value={departmentId}
          onChange={(event) => setDepartmentId(event.target.value)}
        >
          {data.departments.some((department) => department.id === departmentId) ? null : (
            <option value={departmentId}>{release.departmentName} (desligada)</option>
          )}
          {data.departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name}
            </option>
          ))}
        </select>
      </div>
      <div className={fields.field}>
        <label htmlFor={`${id}-deadline`} className={fields.label}>
          Prazo (dias)
        </label>
        <input
          id={`${id}-deadline`}
          className={fields.input}
          inputMode="numeric"
          value={deadline}
          aria-invalid={deadlineDays === null}
          aria-describedby={deadlineDays === null ? `${id}-deadline-error` : undefined}
          onChange={(event) => setDeadline(event.target.value)}
        />
        {deadlineDays === null ? (
          <p id={`${id}-deadline-error`} className={fields.error}>
            O prazo vai de 1 a 365 dias.
          </p>
        ) : null}
      </div>
      <div className={fields.field}>
        <label htmlFor={`${id}-wf`} className={fields.label}>
          Workflow
        </label>
        <select
          id={`${id}-wf`}
          className={fields.select}
          value={workflowId}
          onChange={(event) => setWorkflowId(event.target.value)}
        >
          <option value="">Padrão da prefeitura{defaultName ? ` (${defaultName})` : ''}</option>
          {nonDefaultWorkflows.map((workflow) => (
            <option key={workflow.id} value={workflow.id}>
              {workflow.name}
            </option>
          ))}
        </select>
      </div>
      {release.links.length > 0 ? (
        <fieldset className={fields.field} style={{ border: 0, margin: 0, padding: 0 }}>
          <legend className={fields.label}>Links</legend>
          <p className={fields.help}>
            O endereço de cada botão nesta prefeitura (só https://). Sem endereço, o botão não
            aparece no app{release.mode === 'link_only' ? ' e, sem nenhum, a atividade some' : ''}.
          </p>
          {release.links.map((link) => (
            <div key={link.fieldId} className={fields.field}>
              <label htmlFor={`${id}-${link.fieldId}`} className={fields.label}>
                {link.label}
              </label>
              <input
                id={`${id}-${link.fieldId}`}
                className={fields.input}
                type="url"
                inputMode="url"
                placeholder="https://"
                maxLength={LINK_URL_MAX}
                value={urls[link.fieldId] ?? ''}
                aria-invalid={urlErrors[link.fieldId] ?? false}
                aria-describedby={
                  urlErrors[link.fieldId] ? `${id}-${link.fieldId}-error` : undefined
                }
                onChange={(event) =>
                  setUrls((current) => ({ ...current, [link.fieldId]: event.target.value }))
                }
              />
              {urlErrors[link.fieldId] ? (
                <p id={`${id}-${link.fieldId}-error`} className={fields.error}>
                  Use um endereço completo que comece com https://.
                </p>
              ) : null}
            </div>
          ))}
        </fieldset>
      ) : null}
    </Dialog>
  );
}
