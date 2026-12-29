import { ApiError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_NAME_MAX,
  type WorkflowTemplateDetail,
  type WorkflowTemplateStep,
  type WorkflowTemplateVersion,
  type WorkflowTransitionInput,
  type WorkflowValidationIssue,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Save, Send } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../api';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';
import { FlowBuilder, type FlowBuilderHandle } from '../../workflow/builder/FlowBuilder';
import type { FormGraph } from '../../workflow/builder/form-graph';
import {
  targetForIssue,
  uniqueProblems,
  type BuilderTarget,
  type GraphProblem,
} from '../../workflow/builder/problems';
import type { DiagramStepNode } from '../../workflow/layout';
import { useBackofficeContext } from '../use-backoffice-context';
import {
  findTemplateProblems,
  lockedFormItem,
  newStepItem,
  newTransitionItem,
  patchTransition,
  renameStep,
  setPanelAction,
  toTemplateDefinition,
  type FormItem,
  type TemplateGraphState,
} from '../workflows/editor-form';
import { ProblemItems } from '../workflows/ProblemItems';
import { SaveProblemsAlert } from '../workflows/SaveProblemsAlert';
import styles from '../workflows/WorkflowEditorPage.module.css';
import {
  withTemplateStepRules,
  withTemplateTriggerRules,
  type TemplateStepPatch,
  type TemplateTransitionPatch,
} from './template-field-rules';
import { TemplateStepFields } from './TemplateStepFields';
import { formatDate } from '../../format/date';
import { TemplateTransitionFields } from './TemplateTransitionFields';

interface TemplateFormState extends TemplateGraphState {
  name: string;
  description: string;
  suggestedCategory: string;
}

function toFormState(
  detail: WorkflowTemplateDetail,
  version: WorkflowTemplateVersion,
): TemplateFormState {
  return {
    name: detail.name,
    description: detail.description ?? '',
    suggestedCategory: detail.suggestedCategory ?? '',
    // O template guarda a definição em JSON, sem id por item: o `uid` sai da versão e da posição,
    // para continuar o mesmo se a tela montar o formulário de novo a partir dos mesmos dados.
    steps: version.definition.steps.map((s, index) =>
      lockedFormItem({ ...s }, `${version.id}:step:${index}`),
    ),
    transitions: version.definition.transitions.map((t, index) =>
      lockedFormItem(
        { ...t, allowedActors: [...t.allowedActors], requirements: { ...t.requirements } },
        `${version.id}:transition:${index}`,
      ),
    ),
  };
}

/** Editor de template de workflow com papéis de posto e publicação de novas versões. */
export function WorkflowTemplateEditorPage() {
  const { templateId = '' } = useParams();
  const { session } = useSession();
  const context = useBackofficeContext();
  const queryClient = useQueryClient();
  const toast = useToast();
  const isAdmin = context.data?.platformRole === 'admin';

  const query = useQuery({
    queryKey: ['backoffice', 'workflow-template', templateId],
    queryFn: () => session.withAuth(() => api.backofficeWorkflowTemplate(templateId)),
  });

  const detail = query.data;
  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [edit, setEdit] = useState<{ versionId: string; state: TemplateFormState } | null>(null);
  const [issues, setIssues] = useState<WorkflowValidationIssue[] | null>(null);
  const [publishProblems, setPublishProblems] = useState<{
    versionId: string;
    problems: GraphProblem[];
  } | null>(null);

  const activeVersion = useMemo(() => {
    if (!detail || detail.versions.length === 0) return undefined;
    if (selectedVersionId) {
      const found = detail.versions.find((v) => v.id === selectedVersionId);
      if (found) return found;
    }
    return detail.versions[0];
  }, [detail, selectedVersionId]);

  const form = useMemo<TemplateFormState | null>(() => {
    if (!detail || !activeVersion) return null;
    if (edit && edit.versionId === activeVersion.id) return edit.state;
    return toFormState(detail, activeVersion);
  }, [detail, activeVersion, edit]);

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflow-template', templateId] }),
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflow-templates'] }),
    ]);
  };

  const saveMeta = useMutation({
    mutationFn: (payload: TemplateFormState) =>
      session.withAuth(() =>
        api.backofficeUpdateWorkflowTemplate(templateId, {
          name: payload.name.trim(),
          description: payload.description.trim() || null,
          suggestedCategory: payload.suggestedCategory.trim() || null,
        }),
      ),
    onSuccess: async () => {
      await invalidate();
      toast.show('Dados do template salvos.');
    },
    onError: (error) =>
      toast.show(
        errorCode(error) === 'template_name_taken'
          ? 'Já existe um template com este nome. Escolha outro nome.'
          : generalErrorMessage(error),
      ),
  });

  const publishVersion = useMutation({
    mutationFn: (payload: TemplateFormState) =>
      session.withAuth(() =>
        api.backofficePublishWorkflowTemplateVersion(templateId, toTemplateDefinition(payload)),
      ),
    onSuccess: async (updated) => {
      setSelectedVersionId(updated.versions[0]?.id ?? null);
      setEdit(null);
      setIssues(null);
      setPublishProblems(null);
      await invalidate();
      toast.show(`Versão v${updated.versions[0]?.versionNumber ?? ''} publicada no catálogo.`);
    },
    onError: (error) => {
      if (
        error instanceof ApiError &&
        error.status === 422 &&
        typeof error.body === 'object' &&
        error.body !== null &&
        'issues' in error.body
      ) {
        const body = error.body as { issues?: WorkflowValidationIssue[] };
        setIssues(body.issues ?? []);
        toast.show('Corrija os erros de validação antes de publicar.');
      } else {
        toast.show(generalErrorMessage(error));
      }
    },
  });

  const updateForm = (updater: (prev: TemplateFormState) => TemplateFormState) => {
    if (!activeVersion || !form) return;
    setEdit({ versionId: activeVersion.id, state: updater(form) });
    setIssues(null);
    setPublishProblems(null);
  };

  /** Confere a versão antes de enviar; com problema, mostra o quadro e não chama a API. */
  const publish = (state: TemplateFormState) => {
    const problems = findTemplateProblems(state);
    if (problems.length > 0) {
      if (activeVersion) setPublishProblems({ versionId: activeVersion.id, problems });
      toast.show('A versão não foi publicada. Corrija os pontos indicados.');
      return;
    }
    publishVersion.mutate(state);
  };

  const builderRef = useRef<FlowBuilderHandle>(null);
  const openProblem = useCallback((target: BuilderTarget) => builderRef.current?.open(target), []);

  const toDiagramStep = useCallback(
    (s: FormItem<WorkflowTemplateStep>): DiagramStepNode => ({
      id: s.key,
      uid: s.uid,
      key: s.key,
      name: s.name,
      stepType: s.stepType,
      stationLabel: s.stationRole,
      publicStatus: s.publicStatus,
      slaDays: s.slaDays,
      isInitial: s.isInitial,
      visibleToCitizen: s.visibleToCitizen,
      position: s.position,
    }),
    [],
  );

  const activePublishProblems =
    activeVersion && publishProblems?.versionId === activeVersion.id
      ? publishProblems.problems
      : null;
  // Pendências do 422 ao publicar: vêm com a chave do item, e o alvo é achado no formulário.
  const issueProblems = useMemo<GraphProblem[]>(
    () =>
      form
        ? (issues ?? []).map((issue) => ({
            message: issue.message,
            target: targetForIssue(form, issue),
          }))
        : [],
    [form, issues],
  );
  // Marcados no diagrama, no índice e no painel: a conferência local e as pendências da API.
  const builderProblems = useMemo(
    () => uniqueProblems([...(activePublishProblems ?? []), ...issueProblems]),
    [activePublishProblems, issueProblems],
  );

  if (query.isError) {
    return (
      <div className={styles.page}>
        <div className={styles.content}>
          <p role="alert">Não foi possível carregar o template.</p>
        </div>
      </div>
    );
  }
  if (!detail || !activeVersion || !form) return null;

  // `updateForm` aplica o novo estado sobre `form` (não é o setState funcional do React): os itens
  // novos e a chave renomeada são calculados a partir de `form`, antes de gravar.
  const newStep = (graph: FormGraph<WorkflowTemplateStep, WorkflowTransitionInput>) =>
    newStepItem<WorkflowTemplateStep>(graph.steps, {
      name: `Etapa ${graph.steps.length + 1}`,
      stepType: 'review',
      stationRole: 'Secretaria',
      publicStatus: 'in_progress',
      slaDays: 3,
      isInitial: false,
      visibleToCitizen: false,
      position: null,
      sortOrder: graph.steps.length,
    });

  const newTransition = (
    graph: FormGraph<WorkflowTemplateStep, WorkflowTransitionInput>,
    fromStepKey: string,
    toStepKey: string,
  ) =>
    newTransitionItem<WorkflowTransitionInput>(graph.transitions, {
      label: `Encaminhar ${graph.transitions.length + 1}`,
      fromStepKey,
      toStepKey,
      trigger: 'manual',
      allowedActors: ['manager', 'tenant_admin'],
      requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
      visibleToCitizen: false,
      autoAfterDays: null,
      sortOrder: graph.transitions.length,
    });

  const updateStep = (index: number, patch: TemplateStepPatch) => {
    updateForm((prev) => ({
      ...prev,
      steps: prev.steps.map((step, i) => {
        if (i === index) return withTemplateStepRules(step, patch);
        return patch.isInitial ? { ...step, isInitial: false } : step;
      }),
    }));
  };

  /** Etapa nova acompanha o nome na chave (e as transições ligadas a ela). */
  const updateStepName = (index: number, name: string) => {
    const graph = renameStep(form, index, name);
    updateForm((prev) => ({ ...prev, ...graph }));
  };

  const updateTransition = (index: number, patch: TemplateTransitionPatch) => {
    updateForm((prev) => ({
      ...prev,
      transitions: patchTransition<WorkflowTransitionInput>(prev.transitions, index, patch).map(
        (t, i) => (i === index ? withTemplateTriggerRules(t, patch.trigger) : t),
      ),
    }));
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.backLink} to="/backoffice/templates">
          <ArrowLeft size={16} aria-hidden="true" />
          Voltar para Templates
        </Link>
        <div className={styles.titleRow}>
          <div className={styles.titleGroup}>
            <div className={styles.titleLine}>
              <h1 className={styles.title}>{detail.name}</h1>
              <Badge tone="success">v{activeVersion.versionNumber}</Badge>
            </div>
            <div className={styles.versionBar}>
              <label htmlFor="tpl-version-select" className={styles.subtitle}>
                Versão:
              </label>
              <select
                id="tpl-version-select"
                className={styles.versionSelect}
                value={activeVersion.id}
                onChange={(e) => setSelectedVersionId(e.target.value)}
              >
                {detail.versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.versionNumber} ({formatDate(new Date(v.publishedAt))})
                  </option>
                ))}
              </select>
            </div>
          </div>
          {isAdmin ? (
            <div className={styles.actions}>
              <Button
                variant="secondary"
                size="sm"
                icon={<Save size={15} aria-hidden="true" />}
                disabled={saveMeta.isPending}
                onClick={() => saveMeta.mutate(form)}
              >
                Salvar dados
              </Button>
              <Button
                size="sm"
                icon={<Send size={15} aria-hidden="true" />}
                disabled={publishVersion.isPending}
                onClick={() => publish(form)}
              >
                Publicar nova versão
              </Button>
            </div>
          ) : null}
        </div>
      </header>

      <main className={styles.content}>
        <SaveProblemsAlert
          problems={activePublishProblems}
          title="A versão não foi publicada. Corrija:"
          onOpen={openProblem}
        />

        {issueProblems.length > 0 ? (
          <div role="alert" className={`${styles.validationBox} ${styles.validationError}`}>
            <strong>Corrija as pendências antes de publicar:</strong>
            <ul className={styles.issueList}>
              <ProblemItems problems={issueProblems} onOpen={openProblem} />
            </ul>
          </div>
        ) : null}

        <section className={styles.panel} aria-labelledby="tpl-meta">
          <h2 id="tpl-meta" className={styles.panelTitle}>
            Metadados do template
          </h2>
          <div className={styles.metaGrid}>
            <div className={fields.field}>
              <label htmlFor="tpl-name" className={fields.label}>
                Nome
              </label>
              <input
                id="tpl-name"
                className={fields.input}
                maxLength={WORKFLOW_NAME_MAX}
                value={form.name}
                disabled={!isAdmin}
                onChange={(e) => updateForm((p) => ({ ...p, name: e.target.value }))}
              />
            </div>
            <div className={fields.field}>
              <label htmlFor="tpl-cat" className={fields.label}>
                Atividade sugerida
              </label>
              <input
                id="tpl-cat"
                className={fields.input}
                maxLength={80}
                value={form.suggestedCategory}
                disabled={!isAdmin}
                onChange={(e) => updateForm((p) => ({ ...p, suggestedCategory: e.target.value }))}
              />
            </div>
            <div className={fields.field}>
              <label htmlFor="tpl-desc" className={fields.label}>
                Descrição
              </label>
              <input
                id="tpl-desc"
                className={fields.input}
                maxLength={WORKFLOW_DESCRIPTION_MAX}
                value={form.description}
                disabled={!isAdmin}
                onChange={(e) => updateForm((p) => ({ ...p, description: e.target.value }))}
              />
            </div>
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="tpl-flow">
          <div className={styles.panelHeader}>
            <h2 id="tpl-flow" className={styles.panelTitle}>
              Etapas e transições
            </h2>
            <span className={styles.subtitle}>
              {isAdmin
                ? 'Clique numa etapa ou no rótulo de uma seta para abrir e editar ao lado.'
                : 'Clique numa etapa ou no rótulo de uma seta para ver os detalhes ao lado.'}
            </span>
          </div>
          <FlowBuilder<WorkflowTemplateStep, WorkflowTransitionInput>
            graph={form}
            onChange={(updater) => updateForm((prev) => ({ ...prev, ...updater(prev) }))}
            editable={isAdmin}
            problems={builderProblems}
            openRef={builderRef}
            commitHint="A mudança só vale quando a nova versão for publicada."
            newStep={newStep}
            newTransition={newTransition}
            toDiagramStep={toDiagramStep}
            renderStepFields={(step, index, fieldContext) => (
              <TemplateStepFields
                step={step}
                editable={isAdmin}
                context={fieldContext}
                onRename={(name) => updateStepName(index, name)}
                onChange={(patch) => updateStep(index, patch)}
              />
            )}
            renderTransitionFields={(transition, index, fieldContext) => (
              <TemplateTransitionFields
                transition={transition}
                steps={form.steps}
                editable={isAdmin}
                context={fieldContext}
                onChange={(patch) => updateTransition(index, patch)}
                onPanelAction={(action) =>
                  updateForm((prev) => ({
                    ...prev,
                    transitions: setPanelAction(prev.transitions, index, action),
                  }))
                }
              />
            )}
          />
        </section>
      </main>
    </div>
  );
}
