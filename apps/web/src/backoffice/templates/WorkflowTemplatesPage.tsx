import {
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_NAME_MAX,
  type WorkflowTemplateSummary,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { GitBranch, Plus } from 'lucide-react';
import { useId, useState } from 'react';
import { Link, useNavigate } from 'react-router';
import { api } from '../../api';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { Dialog } from '../../ui/Dialog';
import { TopBar } from '../../ui/TopBar';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';
import sharedTabStyles from '../tenants/tabs/ReadOnlyTab.module.css';
import wfTabStyles from '../tenants/tabs/WorkflowsTab.module.css';
import { useBackofficeContext } from '../use-backoffice-context';

function CreateTemplateDialog({ onClose }: { onClose: () => void }) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const toast = useToast();
  const id = useId();
  const [name, setName] = useState('');
  const [suggestedCategory, setSuggestedCategory] = useState('');
  const [description, setDescription] = useState('');
  const [nameError, setNameError] = useState<string | null>(null);
  const [generalError, setGeneralError] = useState<string | null>(null);

  const create = useMutation({
    mutationFn: () =>
      session.withAuth(() =>
        api.backofficeCreateWorkflowTemplate({
          name: name.trim(),
          description: description.trim() || null,
          suggestedCategory: suggestedCategory.trim() || null,
        }),
      ),
    onSuccess: async (detail) => {
      await queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflow-templates'] });
      toast.show('Template criado.');
      onClose();
      void navigate(`/backoffice/templates/${detail.id}`);
    },
    onError: (error) => {
      if (errorCode(error) === 'template_name_taken') {
        setNameError('Já existe um template com este nome.');
      } else {
        setGeneralError(generalErrorMessage(error));
      }
    },
  });

  return (
    <Dialog
      title="Novo template de workflow"
      subtitle="Modelos reutilizáveis com papéis de secretaria que podem ser aplicados em qualquer prefeitura."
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
            Nome do template
          </label>
          <span className={fields.hint}>obrigatório</span>
        </div>
        <input
          id={`${id}-name`}
          className={fields.input}
          value={name}
          maxLength={WORKFLOW_NAME_MAX}
          placeholder="Ex.: Buraco na via (3 secretarias)"
          aria-invalid={nameError !== null}
          onChange={(e) => {
            setName(e.target.value);
            setNameError(null);
          }}
        />
        {nameError ? <p className={fields.error}>{nameError}</p> : null}
      </div>

      <div className={fields.field}>
        <div className={fields.labelRow}>
          <label htmlFor={`${id}-cat`} className={fields.label}>
            Categoria sugerida
          </label>
          <span className={fields.hint}>opcional</span>
        </div>
        <input
          id={`${id}-cat`}
          className={fields.input}
          value={suggestedCategory}
          maxLength={80}
          placeholder="Ex.: Buraco na via, Poda de árvore"
          onChange={(e) => setSuggestedCategory(e.target.value)}
        />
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
          onChange={(e) => setDescription(e.target.value)}
        />
      </div>
    </Dialog>
  );
}

/** Catálogo global de templates de workflow no Backoffice (Fase 4). */
export function WorkflowTemplatesPage() {
  const { session } = useSession();
  const context = useBackofficeContext();
  const isAdmin = context.data?.platformRole === 'admin';
  const [creating, setCreating] = useState(false);

  const query = useQuery({
    queryKey: ['backoffice', 'workflow-templates'],
    queryFn: () => session.withAuth(() => api.backofficeWorkflowTemplates()),
  });

  const items: WorkflowTemplateSummary[] = query.data?.items ?? [];

  return (
    <>
      {/* O cabeçalho padrão das páginas do backoffice (era um título com estilo próprio). */}
      <TopBar
        title="Templates de workflow"
        subtitle="Fluxos modelo, aplicáveis a qualquer prefeitura ao mapear as secretarias locais"
        actions={
          isAdmin ? (
            <Button
              size="md"
              icon={<Plus size={16} aria-hidden="true" />}
              onClick={() => setCreating(true)}
            >
              Novo template
            </Button>
          ) : undefined
        }
      />
      <main style={{ padding: 24, display: 'flex', flexDirection: 'column', gap: 20 }}>
        {query.isError ? (
          <div role="alert" className={sharedTabStyles.error}>
            <span>Não foi possível carregar o catálogo de templates.</span>
            <Button variant="secondary" size="sm" onClick={() => void query.refetch()}>
              Tentar de novo
            </Button>
          </div>
        ) : query.data ? (
          items.length === 0 ? (
            <p className={sharedTabStyles.state}>Nenhum template cadastrado ainda.</p>
          ) : (
            <div className={wfTabStyles.grid}>
              {items.map((tpl) => (
                <article key={tpl.id} className={wfTabStyles.card}>
                  <div className={wfTabStyles.cardTop}>
                    <div>
                      <h2 className={wfTabStyles.cardTitle}>{tpl.name}</h2>
                      {tpl.description ? (
                        <p className={wfTabStyles.cardDesc}>{tpl.description}</p>
                      ) : null}
                    </div>
                    <div className={wfTabStyles.badges}>
                      {/* Selos que dizem o que são: "v2" em verde lia como "ativo", e a
                          categoria igual ao nome só repetia o título (A285). */}
                      {tpl.latestVersionNumber !== null ? (
                        <Badge tone="muted">{`Versão ${tpl.latestVersionNumber} publicada`}</Badge>
                      ) : (
                        <Badge tone="muted">Sem versão publicada</Badge>
                      )}
                      {tpl.suggestedCategory && tpl.suggestedCategory !== tpl.name ? (
                        <Badge tone="primary">{`Categoria: ${tpl.suggestedCategory}`}</Badge>
                      ) : null}
                    </div>
                  </div>

                  <div>
                    <div className={wfTabStyles.sectionLabel}>Papéis de secretaria necessários</div>
                    {tpl.stationRoles.length === 0 ? (
                      <p className={sharedTabStyles.muted} style={{ fontSize: 13, marginTop: 4 }}>
                        Nenhum papel de secretaria definido.
                      </p>
                    ) : (
                      <div className={wfTabStyles.chips}>
                        {tpl.stationRoles.map((role) => (
                          <span key={role} className={wfTabStyles.chip}>
                            {role}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>

                  <div className={wfTabStyles.cardFooter}>
                    <Link to={`/backoffice/templates/${tpl.id}`}>
                      <Button
                        variant="secondary"
                        size="sm"
                        icon={<GitBranch size={15} aria-hidden="true" />}
                      >
                        {isAdmin ? 'Abrir editor' : 'Visualizar'}
                      </Button>
                    </Link>
                  </div>
                </article>
              ))}
            </div>
          )
        ) : null}
      </main>
      {creating ? <CreateTemplateDialog onClose={() => setCreating(false)} /> : null}
    </>
  );
}
