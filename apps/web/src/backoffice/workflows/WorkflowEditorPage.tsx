import { ApiError } from '@alocidadao/api-client';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  REQUEST_STATUSES,
  REQUEST_STATUS_LABELS,
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_NAME_MAX,
  WORKFLOW_STEP_TYPES,
  WORKFLOW_STEP_TYPE_LABELS,
  WORKFLOW_TRANSITION_ACTORS,
  WORKFLOW_TRANSITION_ACTOR_LABELS,
  WORKFLOW_TRANSITION_TRIGGERS,
  WORKFLOW_TRANSITION_TRIGGER_LABELS,
  WORKFLOW_VERSION_STATUS_LABELS,
  type PanelTransitionKey,
  type RequestStatus,
  type TransitionRequirements,
  type WorkflowDetail,
  type WorkflowStepInput,
  type WorkflowStepType,
  type WorkflowTransitionActor,
  type WorkflowTransitionInput,
  type WorkflowTransitionTrigger,
  type WorkflowValidationIssue,
  type WorkflowVersionDetail,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowRightLeft, CheckCircle2, Plus, Save, Send, Trash2 } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import { ConfirmDialog } from '../../ui/ConfirmDialog';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';
import { WorkflowDiagram } from '../../workflow/WorkflowDiagram';
import type { DiagramStepNode, DiagramTransitionEdge } from '../../workflow/layout';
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
import { KeyInfo } from './KeyInfo';
import { MigrateInstancesDialog } from './MigrateInstancesDialog';
import { PanelActionField } from './PanelActionField';
import { SaveProblemsAlert } from './SaveProblemsAlert';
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

type StepFieldsPatch = Partial<Omit<WorkflowStepInput, 'key' | 'name'>>;
type TransitionFieldsPatch = Partial<Omit<WorkflowTransitionInput, 'key'>>;

/** Aplica a mudança na etapa com as regras do tipo (cidadão e final não têm posto; final não tem prazo). */
function withStepTypeRules(
  step: FormItem<WorkflowStepInput>,
  patch: StepFieldsPatch,
): FormItem<WorkflowStepInput> {
  const next = { ...step, ...patch };
  if (next.stepType === 'citizen' || next.stepType === 'final') {
    next.departmentId = null;
    next.useCategoryDepartment = false;
  }
  if (next.stepType === 'final') {
    next.slaDays = null;
    if (!['completed', 'rejected', 'cancelled'].includes(next.publicStatus)) {
      next.publicStatus = 'completed';
    }
  }
  return next;
}

/** Ao trocar o gatilho, ajusta quem pode executar e os dias da ação automática. */
function withTriggerRules(
  transition: FormItem<WorkflowTransitionInput>,
  trigger: WorkflowTransitionTrigger | undefined,
): FormItem<WorkflowTransitionInput> {
  if (!trigger) return transition;
  if (trigger === 'auto_timeout') {
    return {
      ...transition,
      allowedActors: ['system'],
      autoAfterDays: transition.autoAfterDays ?? 7,
    };
  }
  const next = { ...transition, autoAfterDays: null };
  if (trigger === 'field_complete' || trigger === 'field_impediment') {
    next.allowedActors = ['field_agent'];
  } else if (trigger === 'citizen_confirm' || trigger === 'citizen_contest') {
    next.allowedActors = ['citizen'];
  }
  return next;
}

const REQUIREMENT_LABELS: { key: keyof TransitionRequirements; label: string }[] = [
  { key: 'comment', label: 'Comentário' },
  { key: 'reason', label: 'Motivo' },
  { key: 'photo', label: 'Foto' },
  { key: 'team', label: 'Equipe' },
  { key: 'dueDate', label: 'Prazo' },
];

/** Texto da confirmação de publicar: o que muda para as ocorrências novas e as em andamento. */
function publishConfirmText(
  draftNumber: number,
  published: { versionNumber: number; activeInstanceCount: number } | null,
): string {
  if (!published) {
    return 'As novas ocorrências das categorias ligadas a este workflow passam a seguir esta versão.';
  }
  const active = published.activeInstanceCount;
  const ongoing =
    active === 0
      ? `Nenhuma ocorrência está em andamento na v${published.versionNumber}.`
      : `${active === 1 ? 'A ocorrência em andamento' : `As ${active} ocorrências em andamento`} na v${published.versionNumber} ${active === 1 ? 'continua' : 'continuam'} nela até serem migradas.`;
  return `As novas ocorrências das categorias ligadas a este workflow passam a seguir a v${draftNumber}. ${ongoing}`;
}

/** Editor estruturado de workflow de uma prefeitura com preview em React Flow. */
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
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null);
  const [migratingFromVersionId, setMigratingFromVersionId] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<'publish' | 'discard' | null>(null);
  const [validation, setValidation] = useState<{
    versionId: string;
    valid: boolean;
    issues: WorkflowValidationIssue[];
  } | null>(null);
  const [saveProblems, setSaveProblems] = useState<{
    versionId: string;
    problems: string[];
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

  const diagramSteps: DiagramStepNode[] = useMemo(() => {
    if (!form) return [];
    return form.steps.map((step) => ({
      id: step.key,
      key: step.key,
      name: step.name || step.key,
      stepType: step.stepType,
      stationLabel: step.useCategoryDepartment
        ? 'Secretaria da categoria'
        : step.departmentId
          ? (stationNameById.get(step.departmentId) ?? 'Secretaria')
          : null,
      publicStatus: step.publicStatus,
      slaDays: step.slaDays,
      isInitial: step.isInitial,
      visibleToCitizen: step.visibleToCitizen,
      position: step.position,
    }));
  }, [form, stationNameById]);

  const diagramTransitions: DiagramTransitionEdge[] = useMemo(() => {
    if (!form) return [];
    return form.transitions.map((t) => ({
      id: t.uid,
      key: t.key,
      label: t.label || t.key,
      fromStepKey: t.fromStepKey,
      toStepKey: t.toStepKey,
      trigger: t.trigger,
      autoAfterDays: t.autoAfterDays,
    }));
  }, [form]);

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
  // os itens novos e a chave renomeada são calculados aqui, a partir de `form`, antes de gravar.
  const addStep = () => {
    const firstActiveStation = stations.find((s) => s.active)?.id ?? null;
    const step = newStepItem<WorkflowStepInput>(form.steps, {
      name: `Etapa ${form.steps.length + 1}`,
      stepType: 'review',
      departmentId: detail.isDefault ? null : firstActiveStation,
      useCategoryDepartment: detail.isDefault,
      publicStatus: 'in_progress',
      slaDays: 3,
      isInitial: form.steps.length === 0,
      visibleToCitizen: false,
      position: null,
      sortOrder: form.steps.length,
    });
    updateForm((prev) => ({ ...prev, steps: [...prev.steps, step] }));
    setSelectedStepKey(step.key);
  };

  const removeStep = (index: number) => {
    const target = form.steps[index];
    if (!target) return;
    updateForm((prev) => ({
      ...prev,
      steps: prev.steps.filter((_, i) => i !== index),
      transitions: prev.transitions.filter(
        (t) => t.fromStepKey !== target.key && t.toStepKey !== target.key,
      ),
    }));
  };

  const updateStep = (index: number, patch: StepFieldsPatch) => {
    updateForm((prev) => ({
      ...prev,
      steps: prev.steps.map((step, i) => {
        if (i === index) return withStepTypeRules(step, patch);
        return patch.isInitial ? { ...step, isInitial: false } : step;
      }),
    }));
  };

  /** Etapa nova acompanha o nome na chave; a seleção do diagrama acompanha a chave. */
  const updateStepName = (index: number, name: string) => {
    const oldKey = form.steps[index]?.key;
    const graph = renameStep(form, index, name);
    const newKey = graph.steps[index]?.key;
    updateForm((prev) => ({ ...prev, ...graph }));
    if (oldKey && newKey && oldKey !== newKey && selectedStepKey === oldKey) {
      setSelectedStepKey(newKey);
    }
  };

  const addTransition = () => {
    updateForm((prev) => {
      const fromStepKey = prev.steps[0]?.key ?? 'triagem';
      const transition = newTransitionItem<WorkflowTransitionInput>(prev.transitions, {
        label: `Encaminhar ${prev.transitions.length + 1}`,
        fromStepKey,
        toStepKey: prev.steps[1]?.key ?? fromStepKey,
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
        visibleToCitizen: false,
        autoAfterDays: null,
        sortOrder: prev.transitions.length,
      });
      return { ...prev, transitions: [...prev.transitions, transition] };
    });
  };

  const removeTransition = (index: number) => {
    updateForm((prev) => ({
      ...prev,
      transitions: prev.transitions.filter((_, i) => i !== index),
    }));
  };

  const updateTransitionPanelAction = (index: number, action: PanelTransitionKey | null) => {
    updateForm((prev) => ({
      ...prev,
      transitions: setPanelAction(prev.transitions, index, action),
    }));
  };

  const updateTransition = (index: number, patch: TransitionFieldsPatch) => {
    updateForm((prev) => ({
      ...prev,
      transitions: patchTransition<WorkflowTransitionInput>(prev.transitions, index, patch).map(
        (t, i) => (i === index ? withTriggerRules(t, patch.trigger) : t),
      ),
    }));
  };

  const toggleActor = (index: number, actor: WorkflowTransitionActor) => {
    const current = form.transitions[index]?.allowedActors ?? [];
    const next = current.includes(actor) ? current.filter((a) => a !== actor) : [...current, actor];
    if (next.length === 0) return;
    updateTransition(index, { allowedActors: next });
  };

  const toggleRequirement = (index: number, key: keyof TransitionRequirements) => {
    const current = form.transitions[index]?.requirements ?? EMPTY_TRANSITION_REQUIREMENTS;
    updateTransition(index, { requirements: { ...current, [key]: !current[key] } });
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
                  Publicada em {new Date(activeVersion.publishedAt).toLocaleDateString('pt-BR')}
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
        <SaveProblemsAlert problems={activeSaveProblems} />

        {activeValidation ? (
          <div
            role={activeValidation.valid ? 'status' : 'alert'}
            className={`${styles.validationBox} ${
              activeValidation.valid ? styles.validationOk : styles.validationError
            }`}
          >
            {activeValidation.valid ? (
              <strong>Fluxo validado sem pendências. Pronto para publicar.</strong>
            ) : (
              <>
                <strong>
                  Foram encontrados {activeValidation.issues.length}{' '}
                  {activeValidation.issues.length === 1 ? 'problema' : 'problemas'} de validação:
                </strong>
                <ul className={styles.issueList}>
                  {activeValidation.issues.map((issue, idx) => (
                    <li key={`${issue.code}-${idx}`}>{issue.message}</li>
                  ))}
                </ul>
              </>
            )}
          </div>
        ) : null}

        <section className={styles.panel} aria-labelledby="wf-preview-title">
          <div className={styles.panelHeader}>
            <h2 id="wf-preview-title" className={styles.panelTitle}>
              Visualização do fluxo
            </h2>
            <span className={styles.subtitle}>
              Clique em uma etapa do diagrama para destacá-la na lista abaixo.
            </span>
          </div>
          <WorkflowDiagram
            steps={diagramSteps}
            transitions={diagramTransitions}
            selectedStepKey={selectedStepKey}
            onSelectStep={setSelectedStepKey}
            height={360}
          />
        </section>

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

        <section className={styles.panel} aria-labelledby="wf-steps-title">
          <div className={styles.panelHeader}>
            <h2 id="wf-steps-title" className={styles.panelTitle}>
              Etapas ({form.steps.length})
            </h2>
            {isEditable ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus size={15} aria-hidden="true" />}
                onClick={addStep}
              >
                Adicionar etapa
              </Button>
            ) : null}
          </div>

          <div className={styles.itemList}>
            {form.steps.map((step, index) => {
              const needsStation = step.stepType === 'review' || step.stepType === 'field';
              const highlighted = selectedStepKey === step.key;
              return (
                <div
                  key={step.uid}
                  className={`${styles.card} ${highlighted ? styles.cardHighlighted : ''}`}
                >
                  <div className={styles.cardTop}>
                    <span className={styles.cardIndex}>
                      Etapa {index + 1}: {step.name || step.key}
                    </span>
                    {isEditable && form.steps.length > 1 ? (
                      <Button
                        variant="danger-outline"
                        size="sm"
                        aria-label={`Remover etapa ${step.name || step.key}`}
                        onClick={() => removeStep(index)}
                      >
                        Remover
                      </Button>
                    ) : null}
                  </div>

                  <div className={styles.rowGrid}>
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`step-name-${index}`}>
                        Nome exibido
                      </label>
                      <input
                        id={`step-name-${index}`}
                        className={styles.smallInput}
                        value={step.name}
                        disabled={!isEditable}
                        onChange={(e) => updateStepName(index, e.target.value)}
                      />
                    </div>
                    <KeyInfo label="Chave interna" item={step} />
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`step-type-${index}`}>
                        Tipo de etapa
                      </label>
                      <select
                        id={`step-type-${index}`}
                        className={styles.smallSelect}
                        value={step.stepType}
                        disabled={!isEditable}
                        onChange={(e) =>
                          updateStep(index, { stepType: e.target.value as WorkflowStepType })
                        }
                      >
                        {WORKFLOW_STEP_TYPES.map((t) => (
                          <option key={t} value={t}>
                            {WORKFLOW_STEP_TYPE_LABELS[t]}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`step-status-${index}`}>
                        Status público (cidadão)
                      </label>
                      <select
                        id={`step-status-${index}`}
                        className={styles.smallSelect}
                        value={step.publicStatus}
                        disabled={!isEditable}
                        onChange={(e) =>
                          updateStep(index, { publicStatus: e.target.value as RequestStatus })
                        }
                      >
                        {REQUEST_STATUSES.map((st) => (
                          <option key={st} value={st}>
                            {REQUEST_STATUS_LABELS[st]}
                          </option>
                        ))}
                      </select>
                    </div>

                    {needsStation ? (
                      <div>
                        <label className={styles.fieldLabel} htmlFor={`step-dept-${index}`}>
                          Secretaria responsável
                        </label>
                        <select
                          id={`step-dept-${index}`}
                          className={styles.smallSelect}
                          value={
                            step.useCategoryDepartment ? '__category__' : (step.departmentId ?? '')
                          }
                          disabled={!isEditable}
                          onChange={(e) => {
                            if (e.target.value === '__category__') {
                              updateStep(index, {
                                useCategoryDepartment: true,
                                departmentId: null,
                              });
                            } else {
                              updateStep(index, {
                                useCategoryDepartment: false,
                                departmentId: e.target.value || null,
                              });
                            }
                          }}
                        >
                          <option value="">Selecione uma secretaria...</option>
                          {detail.isDefault ? (
                            <option value="__category__">Secretaria da categoria (dinâmica)</option>
                          ) : null}
                          {stations.map((s) => (
                            <option key={s.id} value={s.id}>
                              {s.name}
                              {s.kind === 'central' ? ' (Central)' : ''}
                              {!s.active ? ' (Inativo)' : ''}
                            </option>
                          ))}
                        </select>
                      </div>
                    ) : null}

                    {step.stepType !== 'final' ? (
                      <div>
                        <label className={styles.fieldLabel} htmlFor={`step-sla-${index}`}>
                          Prazo da etapa (dias)
                        </label>
                        <input
                          id={`step-sla-${index}`}
                          type="number"
                          min={1}
                          max={365}
                          className={styles.smallInput}
                          value={step.slaDays ?? ''}
                          disabled={!isEditable}
                          onChange={(e) =>
                            updateStep(index, {
                              slaDays: e.target.value === '' ? null : Number(e.target.value),
                            })
                          }
                        />
                      </div>
                    ) : null}
                  </div>

                  <div className={styles.checksRow}>
                    <label className={styles.checkLabel}>
                      <input
                        type="radio"
                        name="initial-step"
                        checked={step.isInitial}
                        disabled={!isEditable}
                        onChange={() => updateStep(index, { isInitial: true })}
                      />
                      Etapa inicial
                    </label>
                    <label className={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={step.visibleToCitizen}
                        disabled={!isEditable}
                        onChange={(e) => updateStep(index, { visibleToCitizen: e.target.checked })}
                      />
                      Mostrar a secretaria ao cidadão no histórico do app
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="wf-transitions-title">
          <div className={styles.panelHeader}>
            <h2 id="wf-transitions-title" className={styles.panelTitle}>
              Transições ({form.transitions.length})
            </h2>
            {isEditable ? (
              <Button
                variant="secondary"
                size="sm"
                icon={<Plus size={15} aria-hidden="true" />}
                onClick={addTransition}
              >
                Adicionar transição
              </Button>
            ) : null}
          </div>

          <div className={styles.itemList}>
            {form.transitions.map((t, index) => (
              <div key={t.uid} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.cardIndex}>
                    {t.label || t.key} ({t.fromStepKey} → {t.toStepKey})
                  </span>
                  {isEditable ? (
                    <Button
                      variant="danger-outline"
                      size="sm"
                      aria-label={`Remover transição ${t.label || t.key}`}
                      onClick={() => removeTransition(index)}
                    >
                      Remover
                    </Button>
                  ) : null}
                </div>

                <div className={styles.rowGrid}>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`tr-label-${index}`}>
                      Rótulo do botão
                    </label>
                    <input
                      id={`tr-label-${index}`}
                      className={styles.smallInput}
                      value={t.label}
                      disabled={!isEditable}
                      onChange={(e) => updateTransition(index, { label: e.target.value })}
                    />
                  </div>
                  <KeyInfo label="Chave interna" item={t} />
                  <PanelActionField
                    id={`tr-panel-${index}`}
                    item={t}
                    disabled={!isEditable}
                    onChange={(action) => updateTransitionPanelAction(index, action)}
                  />
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`tr-from-${index}`}>
                      Etapa origem
                    </label>
                    <select
                      id={`tr-from-${index}`}
                      className={styles.smallSelect}
                      value={t.fromStepKey}
                      disabled={!isEditable}
                      onChange={(e) => updateTransition(index, { fromStepKey: e.target.value })}
                    >
                      {form.steps.map((s) => (
                        <option key={s.uid} value={s.key}>
                          {s.name} ({s.key})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`tr-to-${index}`}>
                      Etapa destino
                    </label>
                    <select
                      id={`tr-to-${index}`}
                      className={styles.smallSelect}
                      value={t.toStepKey}
                      disabled={!isEditable}
                      onChange={(e) => updateTransition(index, { toStepKey: e.target.value })}
                    >
                      {form.steps.map((s) => (
                        <option key={s.uid} value={s.key}>
                          {s.name} ({s.key})
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`tr-trigger-${index}`}>
                      Gatilho
                    </label>
                    <select
                      id={`tr-trigger-${index}`}
                      className={styles.smallSelect}
                      value={t.trigger}
                      disabled={!isEditable}
                      onChange={(e) =>
                        updateTransition(index, {
                          trigger: e.target.value as WorkflowTransitionTrigger,
                        })
                      }
                    >
                      {WORKFLOW_TRANSITION_TRIGGERS.map((tr) => (
                        <option key={tr} value={tr}>
                          {WORKFLOW_TRANSITION_TRIGGER_LABELS[tr]}
                        </option>
                      ))}
                    </select>
                  </div>
                  {t.trigger === 'auto_timeout' ? (
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`tr-auto-${index}`}>
                        Disparar após (dias)
                      </label>
                      <input
                        id={`tr-auto-${index}`}
                        type="number"
                        min={1}
                        max={365}
                        className={styles.smallInput}
                        value={t.autoAfterDays ?? ''}
                        disabled={!isEditable}
                        onChange={(e) =>
                          updateTransition(index, {
                            autoAfterDays: e.target.value === '' ? null : Number(e.target.value),
                          })
                        }
                      />
                    </div>
                  ) : null}
                </div>

                <div>
                  <span className={styles.fieldLabel}>Quem pode executar</span>
                  <div className={styles.checksRow}>
                    {WORKFLOW_TRANSITION_ACTORS.map((actor) => (
                      <label key={actor} className={styles.checkLabel}>
                        <input
                          type="checkbox"
                          checked={t.allowedActors.includes(actor)}
                          disabled={!isEditable}
                          onChange={() => toggleActor(index, actor)}
                        />
                        {WORKFLOW_TRANSITION_ACTOR_LABELS[actor]}
                      </label>
                    ))}
                  </div>
                </div>

                <div>
                  <span className={styles.fieldLabel}>Exigências na transição</span>
                  <div className={styles.checksRow}>
                    {REQUIREMENT_LABELS.map((req) => (
                      <label key={req.key} className={styles.checkLabel}>
                        <input
                          type="checkbox"
                          checked={t.requirements[req.key]}
                          disabled={!isEditable}
                          onChange={() => toggleRequirement(index, req.key)}
                        />
                        {req.label}
                      </label>
                    ))}
                    <label className={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={t.visibleToCitizen}
                        disabled={!isEditable}
                        onChange={(e) =>
                          updateTransition(index, { visibleToCitizen: e.target.checked })
                        }
                      />
                      Comentário visível ao cidadão
                    </label>
                  </div>
                </div>
              </div>
            ))}
          </div>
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
