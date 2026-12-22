import { WORKFLOW_DESCRIPTION_MAX, WORKFLOW_NAME_MAX } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useId, useMemo, useState } from 'react';
import { useNavigate } from 'react-router';
import { api } from '../../api';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';

export interface ApplyTemplateDialogProps {
  tenantId: string;
  onClose: () => void;
}

/** Assistente de 2 passos para instanciar um template na prefeitura mapeando papéis -> postos locais. */
export function ApplyTemplateDialog({ tenantId, onClose }: ApplyTemplateDialogProps) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const id = useId();

  const templatesQuery = useQuery({
    queryKey: ['backoffice', 'workflow-templates'],
    queryFn: () => session.withAuth(() => api.backofficeWorkflowTemplates()),
  });
  const stationsQuery = useQuery({
    queryKey: ['backoffice', 'stations', tenantId],
    queryFn: () => session.withAuth(() => api.backofficeTenantStations(tenantId)),
  });

  const templates = useMemo(
    () => (templatesQuery.data?.items ?? []).filter((t) => t.latestVersionId !== null),
    [templatesQuery.data],
  );
  const activeStations = useMemo(
    () => (stationsQuery.data?.items ?? []).filter((s) => s.active),
    [stationsQuery.data],
  );

  const [selectedTemplateId, setSelectedTemplateId] = useState('');
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [roleMapping, setRoleMapping] = useState<Record<string, string>>({});
  const [publishImmediately, setPublishImmediately] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const selectedTemplate = templates.find((t) => t.id === selectedTemplateId);
  const allRolesMapped = Boolean(
    selectedTemplate && selectedTemplate.stationRoles.every((role) => Boolean(roleMapping[role])),
  );

  const apply = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeApplyWorkflowTemplate(tenantId, {
          templateVersionId: selectedTemplate!.latestVersionId!,
          name: name.trim(),
          description: description.trim() || null,
          roleMapping,
          publishImmediately,
        }),
      ),
    onSuccess: async (detail) => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenantId] });
      toast.show(
        publishImmediately
          ? 'Workflow criado e publicado a partir do template.'
          : 'Workflow criado em rascunho a partir do template.',
      );
      onClose();
      void navigate(`/backoffice/prefeituras/${tenantId}/workflows/${detail.id}`);
    },
    onError: (error) => {
      const code = errorCode(error);
      if (code === 'workflow_name_taken') {
        setErrorMsg('Já existe um workflow com este nome nesta prefeitura.');
      } else if (code === 'workflow_invalid') {
        setErrorMsg(
          'Não foi possível publicar imediatamente (ex.: etapa de campo cuja secretaria não tem equipe). Desmarque a publicação imediata para ajustar em rascunho.',
        );
      } else {
        setErrorMsg(generalErrorMessage(error));
      }
    },
  });

  return (
    <Dialog
      title="Criar workflow a partir de template"
      subtitle="Escolha um modelo do catálogo e associe cada papel às secretarias ativas desta prefeitura."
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
            disabled={
              !selectedTemplate || !allRolesMapped || name.trim().length < 2 || apply.isPending
            }
            onClick={() => apply.mutate()}
          >
            Criar workflow
          </Button>
        </>
      }
    >
      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-tpl`} className={fields.label}>
            Template
          </label>
          <span className={fields.hint}>obrigatório</span>
        </div>
        <select
          id={`${id}-tpl`}
          className={fields.select}
          value={selectedTemplateId}
          onChange={(e) => {
            const nextId = e.target.value;
            setSelectedTemplateId(nextId);
            setErrorMsg(null);
            const tpl = templates.find((t) => t.id === nextId);
            if (tpl) {
              setName(tpl.name);
              setDescription(tpl.description ?? '');
              setRoleMapping({});
            }
          }}
        >
          <option value="">Selecione um template…</option>
          {templates.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.name} (v{tpl.latestVersionNumber})
              {tpl.suggestedCategory ? ` · ${tpl.suggestedCategory}` : ''}
            </option>
          ))}
        </select>
      </div>

      {selectedTemplate ? (
        <>
          <div className={fields.field}>
            <div className={fields.labelRow}>
              <label htmlFor={`${id}-name`} className={fields.label}>
                Nome do workflow nesta prefeitura
              </label>
              <span className={fields.hint}>obrigatório</span>
            </div>
            <input
              id={`${id}-name`}
              className={fields.input}
              maxLength={WORKFLOW_NAME_MAX}
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setErrorMsg(null);
              }}
            />
          </div>

          <div className={fields.field}>
            <label htmlFor={`${id}-desc`} className={fields.label}>
              Descrição
            </label>
            <input
              id={`${id}-desc`}
              className={fields.input}
              maxLength={WORKFLOW_DESCRIPTION_MAX}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>

          {selectedTemplate.stationRoles.map((role) => (
            <div key={role} className={fields.field}>
              <div className={fields.labelRow}>
                <label htmlFor={`${id}-role-${role}`} className={fields.label}>
                  Secretaria para “{role}”
                </label>
                <span className={fields.hint}>obrigatório</span>
              </div>
              <select
                id={`${id}-role-${role}`}
                className={fields.select}
                value={roleMapping[role] ?? ''}
                onChange={(e) => setRoleMapping((prev) => ({ ...prev, [role]: e.target.value }))}
              >
                <option value="">Selecione uma secretaria ativa…</option>
                {activeStations.map((station) => (
                  <option key={station.id} value={station.id}>
                    {station.name}
                    {station.kind === 'central' ? ' (Central)' : ''}
                  </option>
                ))}
              </select>
            </div>
          ))}

          <label className={fields.label} style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <input
              type="checkbox"
              checked={publishImmediately}
              onChange={(e) => setPublishImmediately(e.target.checked)}
            />
            Publicar imediatamente após criar
          </label>
        </>
      ) : null}
    </Dialog>
  );
}
