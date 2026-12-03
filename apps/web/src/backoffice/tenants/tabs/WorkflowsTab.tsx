import {
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_NAME_MAX,
  type WorkflowSummary,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRightLeft, GitBranch, LayoutTemplate, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { Badge } from '../../../ui/Badge';
import { Button } from '../../../ui/Button';
import { Dialog } from '../../../ui/Dialog';
import fields from '../../../ui/Field.module.css';
import { useToast } from '../../../ui/Toast';
import { ApplyTemplateDialog } from '../../workflows/ApplyTemplateDialog';
import { MigrateInstancesDialog } from '../../workflows/MigrateInstancesDialog';
import type { TenantTabProps } from '../tenant-tabs';
import sharedStyles from './ReadOnlyTab.module.css';
import styles from './WorkflowsTab.module.css';

function CreateWorkflowDialog({ tenantId, onClose }: { tenantId: string; onClose: () => void }) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeCreateWorkflow(tenantId, {
          name: name.trim(),
          description: description.trim() || null,
        }),
      ),
    onSuccess: async (detail) => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenantId] });
      toast.show('Workflow criado em rascunho.');
      onClose();
      void navigate(`/backoffice/prefeituras/${tenantId}/workflows/${detail.id}`);
    },
    onError: (error) => {
      if (errorCode(error) === 'workflow_name_taken') {
        setNameError('Já existe um workflow com este nome nesta prefeitura.');
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  return (
    <Dialog
      title="Novo workflow"
      subtitle="O workflow é criado em rascunho (v1). Publique-o depois de configurar postos e transições."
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
            disabled={name.trim().length < 2 || create.isPending}
            onClick={() => create.mutate()}
          >
            Criar e editar
          </Button>
        </>
      }
    >
      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-name`} className={fields.label}>
            Nome do workflow
          </label>
          <span className={fields.hint}>obrigatório</span>
        </div>
        <input
          id={`${id}-name`}
          className={fields.input}
          value={name}
          maxLength={WORKFLOW_NAME_MAX}
          placeholder="Ex.: Buraco na via (3 postos)"
          aria-invalid={nameError !== null}
          onChange={(event) => {
            setName(event.target.value);
            setNameError(null);
          }}
        />
        {nameError ? <p className={fields.error}>{nameError}</p> : null}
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
          maxLength={WORKFLOW_DESCRIPTION_MAX}
          value={description}
          placeholder="Quando usar este fluxo"
          onChange={(event) => setDescription(event.target.value)}
        />
      </div>
    </Dialog>
  );
}

/** Aba Workflows da P3: lista de fluxos da prefeitura e acesso ao editor. */
export function WorkflowsTab({ tenant, isAdmin }: TenantTabProps) {
  const { session } = useSession();
  const [creating, setCreating] = useState(false);
  const [applyingTemplate, setApplyingTemplate] = useState(false);
  const [migrating, setMigrating] = useState<{
    workflowId: string;
    fromVersionId: string;
  } | null>(null);

  const query = useQuery({
    queryKey: ['backoffice', 'workflows', tenant.id],
    queryFn: () => session.withAuth(() => api.backofficeTenantWorkflows(tenant.id)),
  });

  const items = query.data?.items ?? [];

  return (
    <div className={sharedStyles.column}>
      <div className={sharedStyles.header}>
        <p className={sharedStyles.hint}>
          Workflows publicados determinam por quais postos e etapas cada ocorrência passa.
        </p>
        {isAdmin ? (
          <div className={styles.headerActions}>
            <Button
              variant="secondary"
              size="sm"
              icon={<LayoutTemplate size={16} aria-hidden="true" />}
              onClick={() => setApplyingTemplate(true)}
            >
              Criar a partir de template
            </Button>
            <Button
              size="sm"
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={() => setCreating(true)}
            >
              Novo workflow
            </Button>
          </div>
        ) : null}
      </div>

      {query.isError ? (
        <div role="alert" className={sharedStyles.error}>
          <span>Não foi possível carregar os workflows.</span>
          <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
            Tentar de novo
          </Button>
        </div>
      ) : query.data ? (
        items.length === 0 ? (
          <p className={sharedStyles.state}>Nenhum workflow configurado.</p>
        ) : (
          <div className={styles.grid}>
            {items.map((wf: WorkflowSummary) => {
              const archivedWithActive = wf.versions.filter(
                (v) => v.status === 'archived' && v.activeInstanceCount > 0,
              );
              return (
                <article key={wf.id} className={styles.card}>
                  <div className={styles.cardTop}>
                    <div>
                      <h2 className={styles.cardTitle}>{wf.name}</h2>
                      {wf.description ? <p className={styles.cardDesc}>{wf.description}</p> : null}
                    </div>
                    <div className={styles.badges}>
                      {wf.isDefault ? <Badge tone="primary">Padrão</Badge> : null}
                      {wf.publishedVersionNumber !== null ? (
                        <Badge tone="success">v{wf.publishedVersionNumber} publicada</Badge>
                      ) : (
                        <Badge tone="warning">Sem publicação</Badge>
                      )}
                      {wf.hasDraft ? <Badge tone="warning">Rascunho</Badge> : null}
                    </div>
                  </div>

                  <div>
                    <div className={styles.sectionLabel}>Categorias vinculadas</div>
                    {wf.categories.length === 0 ? (
                      <p className={sharedStyles.muted} style={{ fontSize: 13, marginTop: 4 }}>
                        Nenhuma categoria vinculada.
                      </p>
                    ) : (
                      <div className={styles.chips}>
                        {wf.categories.map((cat) => (
                          <span key={cat.id} className={styles.chip}>
                            {cat.name}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  {archivedWithActive.length > 0 ? (
                    <div className={styles.versions}>
                      {archivedWithActive.map((v) => (
                        <div key={v.versionId} className={styles.versionRow}>
                          <span>
                            v{v.versionNumber} (arquivada): <strong>{v.activeInstanceCount}</strong>{' '}
                            em andamento
                          </span>
                          {isAdmin && wf.publishedVersionNumber !== null ? (
                            <Button
                              variant="secondary"
                              size="sm"
                              icon={<ArrowRightLeft size={14} aria-hidden="true" />}
                              onClick={() =>
                                setMigrating({ workflowId: wf.id, fromVersionId: v.versionId })
                              }
                            >
                              Migrar
                            </Button>
                          ) : null}
                        </div>
                      ))}
                    </div>
                  ) : null}

                  <div className={styles.cardFooter}>
                    <Link to={`/backoffice/prefeituras/${tenant.id}/workflows/${wf.id}`}>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<GitBranch size={15} aria-hidden="true" />}
                      >
                        {isAdmin ? 'Abrir editor' : 'Visualizar fluxo'}
                      </Button>
                    </Link>
                  </div>
                </article>
              );
            })}
          </div>
        )
      ) : null}

      {creating ? (
        <CreateWorkflowDialog tenantId={tenant.id} onClose={() => setCreating(false)} />
      ) : null}
      {applyingTemplate ? (
        <ApplyTemplateDialog tenantId={tenant.id} onClose={() => setApplyingTemplate(false)} />
      ) : null}
      {migrating ? (
        <MigrateInstancesDialog
          tenantId={tenant.id}
          workflowId={migrating.workflowId}
          fromVersionId={migrating.fromVersionId}
          onClose={() => setMigrating(null)}
        />
      ) : null}
    </div>
  );
}
