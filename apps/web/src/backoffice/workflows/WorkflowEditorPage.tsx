import { ApiError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_NAME_MAX,
  WORKFLOW_VERSION_STATUS_LABELS,
  type WorkflowDetail,
  type WorkflowStepInput,
  type WorkflowTransitionInput,
  type WorkflowValidationIssue,
  type WorkflowVersionDetail,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRightLeft, CheckCircle2, Plus, Save, Send, Trash2 } from 'lucide-react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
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
  DraftProblemsError,
  draftSaveProblems,
  findDraftProblems,
  newStepItem,
  newTransitionItem,
  patchTransition,
  renameStep,
  setPanelAction,
  toDraftSaveBody,
  type DraftFormState,
  type FormItem,
} from './editor-form';
import {
  withStepTypeRules,
  withTriggerRules,
  type StepFieldsPatch,
  type TransitionFieldsPatch,
} from './field-rules';
import { MigrateInstancesDialog } from './MigrateInstancesDialog';
import { SaveProblemsAlert } from './SaveProblemsAlert';
import { StepFields } from './StepFields';
import { TransitionFields } from './TransitionFields';
import { ValidationResult } from './ValidationResult';
import { formatDate } from '../../format/date';
import styles from './WorkflowEditorPage.module.css';

function toFormState(detail: WorkflowDetail, version: WorkflowVersionDetail): DraftFormState {
  return {
    name: detail.name,
    description: detail.description ?? '',
    steps: version.steps.map((s) => ({
      uid: s.id,
      keyLocked: true,
      key: s.key,
      name: s.name,
      stepType: s.stepType,
      departmentId: s.departmentId,
      useCategoryDepartment: s.useCategoryDepartment,
      publicStatus: s.publicStatus,
      slaDays: s.slaDays,
      isInitial: s.isInitial,
      visibleToCitizen: s.visibleToCitizen,
      position: s.position,
      sortOrder: s.sortOrder,
    })),
    transitions: version.transitions.map((t) => ({
      uid: t.id,
      keyLocked: true,
      key: t.key,
      label: t.label,
      fromStepKey: t.fromStepKey,
      toStepKey: t.toStepKey,
      trigger: t.trigger,
      allowedActors: [...t.allowedActors],
      requirements: { ...t.requirements },
      visibleToCitizen: t.visibleToCitizen,
      autoAfterDays: t.autoAfterDays,
      sortOrder: t.sortOrder,
    })),
  };
}

/** Texto da confirmação de publicar: o que muda para as ocorrências novas e as em andamento. */
function publishConfirmText(
  draftNumber: number,
  published: { versionNumber: number; activeInstanceCount: number } | null,
): string {
  if (!published) {
    return 'As novas ocorrências das atividades ligadas a este workflow passam a seguir esta versão.';
  }
  const active = published.activeInstanceCount;
  const ongoing =
    active === 0
      ? `Nenhuma ocorrência está em andamento na v${published.versionNumber}.`
      : `${active === 1 ? 'A ocorrência em andamento' : `As ${active} ocorrências em andamento`} na v${published.versionNumber} ${active === 1 ? 'continua' : 'continuam'} nela até serem migradas.`;
  return `As novas ocorrências das atividades ligadas a este workflow passam a seguir a v${draftNumber}. ${ongoing}`;
}

/** Editor do workflow de uma prefeitura: dados, versões e o montador do fluxo (diagrama, painel e índice). */
export function WorkflowEditorPage() {
  const { id: tenantId = '', workflowId = '' } = useParams();
  const { session } = useSession();
  const context = useBackofficeContext();
  const queryClient = useQueryClient();
  const toast = useToast();
  const navigate = useNavigate();

  const isAdmin = context.data?.platformRole === 'admin';

  const workflowQuery = useQuery({
    queryKey: ['backoffice', 'workflow', tenantId, workflowId],
    queryFn: () => session.withAuth(() => api.backofficeWorkflow(tenantId, workflowId)),
  });

  const stationsQuery = useQuery({
    queryKey: ['backoffice', 'stations', tenantId],
    queryFn: () => session.withAuth(() => api.backofficeTenantStations(tenantId)),
  });

  const detail = workflowQuery.data;
  const stations = useMemo(() => stationsQuery.data?.items ?? [], [stationsQuery.data]);
  const stationNameById = useMemo(() => new Map(stations.map((s) => [s.id, s.name])), [stations]);

  const [selectedVersionId, setSelectedVersionId] = useState<string | null>(null);
  const [draftEdit, setDraftEdit] = useState<{ versionId: string; state: DraftFormState } | null>(
    null,
  );
  const [migratingFromVersionId, setMigratingFromVersionId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'publish' | 'discard' | null>(null);
  const [validation, setValidation] = useState<{
    versionId: string;
    valid: boolean;
    issues: WorkflowValidationIssue[];
  } | null>(null);
  const [saveProblems, setSaveProblems] = useState<{
    versionId: string;
    problems: GraphProblem[];
  } | null>(null);

  const activeVersion = useMemo(() => {
    if (!detail || detail.versions.length === 0) return undefined;
    if (selectedVersionId) {
      const found = detail.versions.find((v) => v.id === selectedVersionId);
      if (found) return found;
    }
    return detail.versions.find((v) => v.status === 'draft') ?? detail.versions[0];
  }, [detail, selectedVersionId]);

  const form = useMemo<DraftFormState | null>(() => {
    if (!detail || !activeVersion) return null;
    if (draftEdit && draftEdit.versionId === activeVersion.id) return draftEdit.state;
    return toFormState(detail, activeVersion);
  }, [detail, activeVersion, draftEdit]);

  const dirty = Boolean(activeVersion && draftEdit?.versionId === activeVersion.id);
  const activeValidation =
    activeVersion && validation?.versionId === activeVersion.id ? validation : null;
  const activeSaveProblems =
    activeVersion && saveProblems?.versionId === activeVersion.id ? saveProblems.problems : null;

  const publishedVersion = detail?.versions.find((v) => v.status === 'published') ?? null;
  const isEditable = Boolean(isAdmin && activeVersion?.status === 'draft');
  const hasDraft = Boolean(detail?.versions.some((v) => v.status === 'draft'));

  const invalidate = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflow', tenantId, workflowId] }),
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenantId] }),
    ]);
  };

  /** Grava o formulário; recusa antes de chamar a API quando já se sabe o que está errado. */
  const saveForm = async (state: DraftFormState) => {
    const problems = findDraftProblems(state);
    if (problems.length > 0) throw new DraftProblemsError(problems);
    return session.withAuth(() =>
      api.backofficeSaveWorkflowDraft(tenantId, workflowId, toDraftSaveBody(state)),
    );
  };

  /**
   * Validar e Publicar gravam antes o que foi editado. A resposta já é o workflow salvo: entra no
   * cache para a tela não voltar a mostrar a versão anterior enquanto recarrega.
   */
  const saveBeforeAction = async () => {
    if (!isEditable || !dirty || !form) return;
    const saved = await saveForm(form);
    queryClient.setQueryData(['backoffice', 'workflow', tenantId, workflowId], saved);
    void queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenantId] });
    setDraftEdit(null);
    setSaveProblems(null);
  };

  /** Mostra o motivo quando a falha foi ao salvar o rascunho; devolve se tratou o erro. */
  const showSaveProblems = (error: unknown): boolean => {
    const problems = form ? draftSaveProblems(error, form) : null;
    if (!problems || !activeVersion) return false;
    setSaveProblems({ versionId: activeVersion.id, problems });
    toast.show('O rascunho não foi salvo. Corrija os pontos indicados.');
    return true;
  };

  const createDraft = useMutation({
    mutationFn: () =>
      session.withAuth(() => api.backofficeCreateWorkflowDraft(tenantId, workflowId)),
    onSuccess: async (updated) => {
      const newDraft = updated.versions.find((v) => v.status === 'draft');
      if (newDraft) setSelectedVersionId(newDraft.id);
      setDraftEdit(null);
      setValidation(null);
      await invalidate();
      toast.show('Nova versão em rascunho criada.');
    },
    onError: (error) => toast.show(generalErrorMessage(error)),
  });

  const saveDraft = useMutation({
    mutationFn: saveForm,
    onSuccess: async (saved) => {
      queryClient.setQueryData(['backoffice', 'workflow', tenantId, workflowId], saved);
      setDraftEdit(null);
      setSaveProblems(null);
      await invalidate();
      toast.show('Rascunho salvo.');
    },
    onError: (error) => {
      if (showSaveProblems(error)) return;
      toast.show(generalErrorMessage(error));
    },
  });

  const validateWorkflow = useMutation({
    mutationFn: async () => {
      await saveBeforeAction();
      return session.withAuth(() => api.backofficeValidateWorkflow(tenantId, workflowId));
    },
    onSuccess: (result) => {
      if (activeVersion) setValidation({ versionId: activeVersion.id, ...result });
      toast.show(
        result.valid ? 'Workflow válido e pronto para publicar.' : 'Há ajustes pendentes.',
      );
    },
    onError: (error) => {
      if (showSaveProblems(error)) return;
      toast.show(generalErrorMessage(error));
    },
  });

  const publishWorkflow = useMutation({
    mutationFn: async () => {
      await saveBeforeAction();
      return session.withAuth(() => api.backofficePublishWorkflow(tenantId, workflowId));
    },
    onSuccess: async (updated) => {
      const pub = updated.versions.find((v) => v.status === 'published');
      if (pub) setSelectedVersionId(pub.id);
      setDraftEdit(null);
      setValidation(null);
      setConfirming(null);
      await invalidate();
      toast.show('Versão publicada com sucesso.');
    },
    onError: (error) => {
      if (showSaveProblems(error)) {
        setConfirming(null);
        return;
      }
      if (
        error instanceof ApiError &&
        error.status === 422 &&
        typeof error.body === 'object' &&
        error.body !== null &&
        'issues' in error.body
      ) {
        const body = error.body as { issues?: WorkflowValidationIssue[] };
        if (activeVersion) {
          setValidation({
            versionId: activeVersion.id,
            valid: false,
            issues: body.issues ?? [],
          });
        }
        setConfirming(null);
        toast.show('Corrija os erros de validação antes de publicar.');
      } else {
        toast.show(generalErrorMessage(error));
      }
    },
  });

  const busy = saveDraft.isPending || validateWorkflow.isPending || publishWorkflow.isPending;

  const discardDraft = useMutation({
    mutationFn: () =>
      session.withAuth(() => api.backofficeDiscardWorkflowDraft(tenantId, workflowId)),
    onSuccess: async () => {
      const hadOtherVersions = (detail?.versions.length ?? 0) > 1;
      setConfirming(null);
      setDraftEdit(null);
      setValidation(null);
      await invalidate();
      toast.show('Rascunho descartado.');
      if (!hadOtherVersions) {
        void navigate(`/backoffice/prefeituras/${tenantId}?aba=workflows`);
      } else {
        setSelectedVersionId(null);
      }
    },
    onError: (error) => toast.show(generalErrorMessage(error)),
  });

  const updateForm = (updater: (prev: DraftFormState) => DraftFormState) => {
    if (!activeVersion || !form) return;
    setDraftEdit({ versionId: activeVersion.id, state: updater(form) });
    setValidation(null);
    setSaveProblems(null);
  };

  const builderRef = useRef<FlowBuilderHandle>(null);
  const openProblem = useCallback((target: BuilderTarget) => builderRef.current?.open(target), []);

  const toDiagramStep = useCallback(
    (step: FormItem<WorkflowStepInput>): DiagramStepNode => ({
      id: step.key,
      uid: step.uid,
      key: step.key,
      name: step.name,
      stepType: step.stepType,
      stationLabel: step.useCategoryDepartment
        ? 'Secretaria da atividade'
        : step.departmentId
          ? (stationNameById.get(step.departmentId) ?? 'Secretaria')
          : null,
      publicStatus: step.publicStatus,
      slaDays: step.slaDays,
      isInitial: step.isInitial,
      visibleToCitizen: step.visibleToCitizen,
      position: step.position,
    }),
    [stationNameById],
  );

  // Problemas do Validar ou do publicar, que vêm com a chave do item: o alvo é achado no formulário.
  const validationProblems = useMemo<GraphProblem[]>(
    () =>
      form
        ? (activeValidation?.issues ?? []).map((issue) => ({
            message: issue.message,
            target: targetForIssue(form, issue),
          }))
        : [],
    [form, activeValidation],
  );
  // Marcados no diagrama, no índice e no painel: os do salvar (conferência local e 422) e os acima.
  const builderProblems = useMemo(
    // A mesma frase pode vir do salvar e do Validar: uma vez só no painel.
    () => uniqueProblems([...(activeSaveProblems ?? []), ...validationProblems]),
    [activeSaveProblems, validationProblems],
  );

  if (workflowQuery.isError) {
    return (
      <div className={styles.page}>
        <div className={styles.content}>
          <div role="alert">
            <p>Não foi possível carregar o workflow.</p>
            <Button variant="secondary" size="sm" onClick={() => void workflowQuery.refetch()}>
              Tentar de novo
            </Button>
          </div>
        </div>
      </div>
    );
  }

  if (!detail || !activeVersion || !form) return null;

  // `updateForm` aplica o novo estado sobre `form` (não é o setState funcional do React): por isso
  // os itens novos e a chave renomeada são calculados a partir de `form`, antes de gravar.
  const newStep = (graph: FormGraph<WorkflowStepInput, WorkflowTransitionInput>) => {
    const firstActiveStation = stations.find((s) => s.active)?.id ?? null;
    return newStepItem<WorkflowStepInput>(graph.steps, {
      name: `Etapa ${graph.steps.length + 1}`,
      stepType: 'review',
      departmentId: detail.isDefault ? null : firstActiveStation,
      useCategoryDepartment: detail.isDefault,
      publicStatus: 'in_progress',
      slaDays: 3,
      isInitial: graph.steps.length === 0,
      visibleToCitizen: false,
      position: null,
      sortOrder: graph.steps.length,
    });
  };

  const newTransition = (
    graph: FormGraph<WorkflowStepInput, WorkflowTransitionInput>,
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

  const updateStep = (index: number, patch: StepFieldsPatch) => {
    updateForm((prev) => ({
      ...prev,
      steps: prev.steps.map((step, i) => {
        if (i === index) return withStepTypeRules(step, patch);
        return patch.isInitial ? { ...step, isInitial: false } : step;
      }),
    }));
  };

  /** Etapa nova acompanha o nome na chave (e as transições ligadas a ela). */
  const updateStepName = (index: number, name: string) => {
    const graph = renameStep(form, index, name);
    updateForm((prev) => ({ ...prev, ...graph }));
  };

  const updateTransition = (index: number, patch: TransitionFieldsPatch) => {
    updateForm((prev) => ({
      ...prev,
      transitions: patchTransition<WorkflowTransitionInput>(prev.transitions, index, patch).map(
        (t, i) => (i === index ? withTriggerRules(t, patch.trigger) : t),
      ),
    }));
  };

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <Link className={styles.backLink} to={`/backoffice/prefeituras/${tenantId}?aba=workflows`}>
          <ArrowLeft size={16} aria-hidden="true" />
          Voltar para Workflows da prefeitura
        </Link>

        <div className={styles.titleRow}>
          <div className={styles.titleGroup}>
            <div className={styles.titleLine}>
              <h1 className={styles.title}>{detail.name}</h1>
              {detail.isDefault ? <Badge tone="primary">Fluxo padrão</Badge> : null}
              <Badge
                tone={
                  activeVersion.status === 'published'
                    ? 'success'
                    : activeVersion.status === 'draft'
                      ? 'warning'
                      : 'muted'
                }
              >
                v{activeVersion.versionNumber} ·{' '}
                {WORKFLOW_VERSION_STATUS_LABELS[activeVersion.status]}
              </Badge>
            </div>
            <div className={styles.versionBar}>
              <label htmlFor="version-select" className={styles.subtitle}>
                Versão:
              </label>
              <select
                id="version-select"
                className={styles.versionSelect}
                value={activeVersion.id}
                onChange={(event) => setSelectedVersionId(event.target.value)}
              >
                {detail.versions.map((v) => (
                  <option key={v.id} value={v.id}>
                    v{v.versionNumber} ({WORKFLOW_VERSION_STATUS_LABELS[v.status]})
                    {v.activeInstanceCount > 0 ? ` — ${v.activeInstanceCount} ativas` : ''}
                  </option>
                ))}
              </select>
              {activeVersion.publishedAt ? (
                <span className={styles.subtitle}>
                  Publicada em {formatDate(new Date(activeVersion.publishedAt))}
                  {activeVersion.publishedByName ? ` por ${activeVersion.publishedByName}` : ''}
                </span>
              ) : null}
            </div>
          </div>

          <div className={styles.actions}>
            {isAdmin &&
            activeVersion.status === 'archived' &&
            activeVersion.activeInstanceCount > 0 &&
            detail.versions.some((v) => v.status === 'published') ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<ArrowRightLeft size={15} aria-hidden="true" />}
                onClick={() => setMigratingFromVersionId(activeVersion.id)}
              >
                Migrar ocorrências ({activeVersion.activeInstanceCount})
              </Button>
            ) : null}
            {isAdmin && !hasDraft ? (
              <Button
                size="sm"
                icon={<Plus size={15} aria-hidden="true" />}
                disabled={createDraft.isPending}
                onClick={() => createDraft.mutate()}
              >
                Nova versão (rascunho)
              </Button>
            ) : null}
            {isEditable ? (
              <>
                <Button
                  variant="danger-outline"
                  size="sm"
                  icon={<Trash2 size={15} aria-hidden="true" />}
                  disabled={discardDraft.isPending}
                  onClick={() => setConfirming('discard')}
                >
                  Descartar rascunho
                </Button>
                <span className={styles.actionGap} aria-hidden="true" />
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<Save size={15} aria-hidden="true" />}
                  disabled={busy}
                  onClick={() => saveDraft.mutate(form)}
                >
                  Salvar rascunho
                </Button>
                <Button
                  variant="secondary"
                  size="sm"
                  icon={<CheckCircle2 size={15} aria-hidden="true" />}
                  disabled={busy}
                  onClick={() => validateWorkflow.mutate()}
                >
                  Validar
                </Button>
                <Button
                  size="sm"
                  icon={<Send size={15} aria-hidden="true" />}
                  disabled={busy}
                  onClick={() => setConfirming('publish')}
                >
                  Publicar versão
                </Button>
              </>
            ) : null}
          </div>
        </div>
      </header>

      <main className={styles.content}>
        <SaveProblemsAlert problems={activeSaveProblems} onOpen={openProblem} />

        {activeValidation ? (
          <ValidationResult
            valid={activeValidation.valid}
            problems={validationProblems}
            onOpen={openProblem}
          />
        ) : null}

        <section className={styles.panel} aria-labelledby="wf-meta-title">
          <h2 id="wf-meta-title" className={styles.panelTitle}>
            Dados do workflow
          </h2>
          <div className={styles.metaGrid}>
            <div className={fields.field}>
              <label htmlFor="wf-name" className={fields.label}>
                Nome
              </label>
              <input
                id="wf-name"
                className={fields.input}
                maxLength={WORKFLOW_NAME_MAX}
                value={form.name}
                disabled={!isEditable}
                onChange={(event) => updateForm((prev) => ({ ...prev, name: event.target.value }))}
              />
            </div>
            <div className={fields.field}>
              <label htmlFor="wf-desc" className={fields.label}>
                Descrição
              </label>
              <input
                id="wf-desc"
                className={fields.input}
                maxLength={WORKFLOW_DESCRIPTION_MAX}
                value={form.description}
                disabled={!isEditable}
                onChange={(event) =>
                  updateForm((prev) => ({ ...prev, description: event.target.value }))
                }
              />
            </div>
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="wf-flow-title">
          <div className={styles.panelHeader}>
            <h2 id="wf-flow-title" className={styles.panelTitle}>
              Etapas e transições
            </h2>
            <span className={styles.subtitle}>
              {isEditable
                ? 'Clique numa etapa ou no rótulo de uma seta para abrir e editar ao lado.'
                : 'Clique numa etapa ou no rótulo de uma seta para ver os detalhes ao lado.'}
            </span>
          </div>
          <FlowBuilder<WorkflowStepInput, WorkflowTransitionInput>
            graph={form}
            onChange={(updater) => updateForm((prev) => ({ ...prev, ...updater(prev) }))}
            editable={isEditable}
            problems={builderProblems}
            openRef={builderRef}
            newStep={newStep}
            newTransition={newTransition}
            toDiagramStep={toDiagramStep}
            renderStepFields={(step, index, fieldContext) => (
              <StepFields
                step={step}
                stations={stations}
                isDefault={detail.isDefault}
                editable={isEditable}
                context={fieldContext}
                onRename={(name) => updateStepName(index, name)}
                onChange={(patch) => updateStep(index, patch)}
              />
            )}
            renderTransitionFields={(transition, index, fieldContext) => (
              <TransitionFields
                transition={transition}
                steps={form.steps}
                editable={isEditable}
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
      {confirming === 'publish' && activeVersion ? (
        <ConfirmDialog
          title={`Publicar a v${activeVersion.versionNumber}?`}
          text={publishConfirmText(activeVersion.versionNumber, publishedVersion)}
          confirmLabel="Publicar versão"
          tone="primary"
          pending={publishWorkflow.isPending}
          onConfirm={() => publishWorkflow.mutate()}
          onClose={() => setConfirming(null)}
        />
      ) : null}
      {confirming === 'discard' && activeVersion ? (
        <ConfirmDialog
          title="Descartar o rascunho?"
          text={`As mudanças da v${activeVersion.versionNumber}, salvas ou não, serão apagadas. A versão publicada continua valendo.`}
          confirmLabel="Descartar rascunho"
          tone="danger"
          pending={discardDraft.isPending}
          onConfirm={() => discardDraft.mutate()}
          onClose={() => setConfirming(null)}
        />
      ) : null}
      {migratingFromVersionId ? (
        <MigrateInstancesDialog
          tenantId={tenantId}
          workflowId={workflowId}
          fromVersionId={migratingFromVersionId}
          onClose={() => setMigratingFromVersionId(null)}
        />
      ) : null}
    </div>
  );
}
