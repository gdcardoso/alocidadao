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
  type RequestStatus,
  type TransitionRequirements,
  type WorkflowStepType,
  type WorkflowTemplateDefinition,
  type WorkflowTemplateDetail,
  type WorkflowTemplateStep,
  type WorkflowTemplateVersion,
  type WorkflowTransitionActor,
  type WorkflowTransitionInput,
  type WorkflowTransitionTrigger,
  type WorkflowValidationIssue,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, Plus, Save, Send } from 'lucide-react';
import { useMemo, useState } from 'react';
import { Link, useParams } from 'react-router';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { Badge } from '../../ui/Badge';
import { Button } from '../../ui/Button';
import fields from '../../ui/Field.module.css';
import { useToast } from '../../ui/Toast';
import { WorkflowDiagram } from '../../workflow/WorkflowDiagram';
import type { DiagramStepNode, DiagramTransitionEdge } from '../../workflow/layout';
import { useBackofficeContext } from '../use-backoffice-context';
import styles from '../workflows/WorkflowEditorPage.module.css';

interface TemplateFormState {
  name: string;
  description: string;
  suggestedCategory: string;
  steps: WorkflowTemplateStep[];
  transitions: WorkflowTransitionInput[];
}

function toFormState(
  detail: WorkflowTemplateDetail,
  version: WorkflowTemplateVersion,
): TemplateFormState {
  return {
    name: detail.name,
    description: detail.description ?? '',
    suggestedCategory: detail.suggestedCategory ?? '',
    steps: version.definition.steps.map((s) => ({ ...s })),
    transitions: version.definition.transitions.map((t) => ({
      ...t,
      allowedActors: [...t.allowedActors],
      requirements: { ...t.requirements },
    })),
  };
}

const REQUIREMENT_LABELS: { key: keyof TransitionRequirements; label: string }[] = [
  { key: 'comment', label: 'Comentário' },
  { key: 'reason', label: 'Motivo' },
  { key: 'photo', label: 'Foto' },
  { key: 'team', label: 'Equipe' },
  { key: 'dueDate', label: 'Prazo' },
];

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
  const [selectedStepKey, setSelectedStepKey] = useState<string | null>(null);
  const [issues, setIssues] = useState<WorkflowValidationIssue[] | null>(null);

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
    onError: (error) => toast.show(generalErrorMessage(error)),
  });

  const publishVersion = useMutation({
    mutationFn: (payload: TemplateFormState) => {
      const definition: WorkflowTemplateDefinition = {
        steps: payload.steps.map((s, index) => ({ ...s, sortOrder: index })),
        transitions: payload.transitions.map((t, index) => ({ ...t, sortOrder: index })),
      };
      return session.withAuth(() =>
        api.backofficePublishWorkflowTemplateVersion(templateId, definition),
      );
    },
    onSuccess: async (updated) => {
      setSelectedVersionId(updated.versions[0]?.id ?? null);
      setEdit(null);
      setIssues(null);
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
  };

  const diagramSteps: DiagramStepNode[] = useMemo(() => {
    if (!form) return [];
    return form.steps.map((s) => ({
      id: s.key,
      key: s.key,
      name: s.name || s.key,
      stepType: s.stepType,
      stationLabel: s.stationRole,
      publicStatus: s.publicStatus,
      slaDays: s.slaDays,
      isInitial: s.isInitial,
      visibleToCitizen: s.visibleToCitizen,
      position: s.position,
    }));
  }, [form]);

  const diagramTransitions: DiagramTransitionEdge[] = useMemo(() => {
    if (!form) return [];
    return form.transitions.map((t, i) => ({
      id: `${t.fromStepKey}-${t.key}-${i}`,
      key: t.key,
      label: t.label || t.key,
      fromStepKey: t.fromStepKey,
      toStepKey: t.toStepKey,
      trigger: t.trigger,
      autoAfterDays: t.autoAfterDays,
    }));
  }, [form]);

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

  const addStep = () => {
    const nextIndex = form.steps.length + 1;
    const key = `etapa_${nextIndex}`;
    updateForm((prev) => ({
      ...prev,
      steps: [
        ...prev.steps,
        {
          key,
          name: `Etapa ${nextIndex}`,
          stepType: 'review',
          stationRole: 'Secretaria',
          publicStatus: 'in_progress',
          slaDays: 3,
          isInitial: false,
          visibleToCitizen: false,
          position: null,
          sortOrder: prev.steps.length,
        },
      ],
    }));
    setSelectedStepKey(key);
  };

  const updateStep = (index: number, patch: Partial<WorkflowTemplateStep>) => {
    updateForm((prev) => {
      const oldKey = prev.steps[index]?.key;
      const steps = prev.steps.map((step, i) => {
        if (patch.isInitial && i !== index) return { ...step, isInitial: false };
        if (i !== index) return step;
        const next = { ...step, ...patch };
        if (next.stepType === 'citizen' || next.stepType === 'final') {
          next.stationRole = null;
        }
        if (next.stepType === 'final') {
          next.slaDays = null;
          if (
            next.publicStatus !== 'completed' &&
            next.publicStatus !== 'rejected' &&
            next.publicStatus !== 'cancelled'
          ) {
            next.publicStatus = 'completed';
          }
        }
        return next;
      });
      const newKey = steps[index]?.key;
      const transitions =
        oldKey && newKey && oldKey !== newKey
          ? prev.transitions.map((t) => ({
              ...t,
              fromStepKey: t.fromStepKey === oldKey ? newKey : t.fromStepKey,
              toStepKey: t.toStepKey === oldKey ? newKey : t.toStepKey,
            }))
          : prev.transitions;
      return { ...prev, steps, transitions };
    });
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

  const addTransition = () => {
    const fromStepKey = form.steps[0]?.key ?? 'triagem';
    const toStepKey = form.steps[1]?.key ?? fromStepKey;
    const index = form.transitions.length + 1;
    updateForm((prev) => ({
      ...prev,
      transitions: [
        ...prev.transitions,
        {
          key: `acao_${index}`,
          label: `Encaminhar ${index}`,
          fromStepKey,
          toStepKey,
          trigger: 'manual',
          allowedActors: ['manager', 'tenant_admin'],
          requirements: { ...EMPTY_TRANSITION_REQUIREMENTS },
          visibleToCitizen: false,
          autoAfterDays: null,
          sortOrder: prev.transitions.length,
        },
      ],
    }));
  };

  const updateTransition = (index: number, patch: Partial<WorkflowTransitionInput>) => {
    updateForm((prev) => ({
      ...prev,
      transitions: prev.transitions.map((t, i) => {
        if (i !== index) return t;
        const next = { ...t, ...patch };
        if (patch.trigger === 'auto_timeout') {
          next.allowedActors = ['system'];
          next.autoAfterDays = next.autoAfterDays ?? 7;
        } else if (patch.trigger) {
          next.autoAfterDays = null;
        }
        return next;
      }),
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
                    v{v.versionNumber} ({new Date(v.publishedAt).toLocaleDateString('pt-BR')})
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
                onClick={() => publishVersion.mutate(form)}
              >
                Publicar nova versão
              </Button>
            </div>
          ) : null}
        </div>
      </header>

      <main className={styles.content}>
        {issues && issues.length > 0 ? (
          <div role="alert" className={`${styles.validationBox} ${styles.validationError}`}>
            <strong>Corrija as pendências antes de publicar:</strong>
            <ul className={styles.issueList}>
              {issues.map((issue, idx) => (
                <li key={`${issue.code}-${idx}`}>{issue.message}</li>
              ))}
            </ul>
          </div>
        ) : null}

        <section className={styles.panel} aria-labelledby="tpl-preview">
          <h2 id="tpl-preview" className={styles.panelTitle}>
            Visualização do template
          </h2>
          <WorkflowDiagram
            steps={diagramSteps}
            transitions={diagramTransitions}
            selectedStepKey={selectedStepKey}
            onSelectStep={setSelectedStepKey}
            height={340}
          />
        </section>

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
                Categoria sugerida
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

        <section className={styles.panel} aria-labelledby="tpl-steps">
          <div className={styles.panelHeader}>
            <h2 id="tpl-steps" className={styles.panelTitle}>
              Etapas ({form.steps.length})
            </h2>
            {isAdmin ? (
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
              const needsRole = step.stepType === 'review' || step.stepType === 'field';
              return (
                <div
                  key={`${step.key}-${index}`}
                  className={`${styles.card} ${selectedStepKey === step.key ? styles.cardHighlighted : ''}`}
                >
                  <div className={styles.cardTop}>
                    <span className={styles.cardIndex}>
                      Etapa {index + 1}: {step.name || step.key}
                    </span>
                    {isAdmin && form.steps.length > 1 ? (
                      <Button variant="danger-outline" size="sm" onClick={() => removeStep(index)}>
                        Remover
                      </Button>
                    ) : null}
                  </div>
                  <div className={styles.rowGrid}>
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`tstep-key-${index}`}>
                        Chave
                      </label>
                      <input
                        id={`tstep-key-${index}`}
                        className={styles.smallInput}
                        value={step.key}
                        disabled={!isAdmin}
                        onChange={(e) => updateStep(index, { key: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`tstep-name-${index}`}>
                        Nome
                      </label>
                      <input
                        id={`tstep-name-${index}`}
                        className={styles.smallInput}
                        value={step.name}
                        disabled={!isAdmin}
                        onChange={(e) => updateStep(index, { name: e.target.value })}
                      />
                    </div>
                    <div>
                      <label className={styles.fieldLabel} htmlFor={`tstep-type-${index}`}>
                        Tipo
                      </label>
                      <select
                        id={`tstep-type-${index}`}
                        className={styles.smallSelect}
                        value={step.stepType}
                        disabled={!isAdmin}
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
                      <label className={styles.fieldLabel} htmlFor={`tstep-status-${index}`}>
                        Status público
                      </label>
                      <select
                        id={`tstep-status-${index}`}
                        className={styles.smallSelect}
                        value={step.publicStatus}
                        disabled={!isAdmin}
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
                    {needsRole ? (
                      <div>
                        <label className={styles.fieldLabel} htmlFor={`tstep-role-${index}`}>
                          Papel do posto (ex.: Obras)
                        </label>
                        <input
                          id={`tstep-role-${index}`}
                          className={styles.smallInput}
                          value={step.stationRole ?? ''}
                          disabled={!isAdmin}
                          placeholder="Ex.: Central, Obras, Vistoria"
                          onChange={(e) =>
                            updateStep(index, { stationRole: e.target.value || null })
                          }
                        />
                      </div>
                    ) : null}
                    {step.stepType !== 'final' ? (
                      <div>
                        <label className={styles.fieldLabel} htmlFor={`tstep-sla-${index}`}>
                          Prazo (dias)
                        </label>
                        <input
                          id={`tstep-sla-${index}`}
                          type="number"
                          min={1}
                          max={365}
                          className={styles.smallInput}
                          value={step.slaDays ?? ''}
                          disabled={!isAdmin}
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
                        name="tpl-initial-step"
                        checked={step.isInitial}
                        disabled={!isAdmin}
                        onChange={() => updateStep(index, { isInitial: true })}
                      />
                      Etapa inicial
                    </label>
                    <label className={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={step.visibleToCitizen}
                        disabled={!isAdmin}
                        onChange={(e) => updateStep(index, { visibleToCitizen: e.target.checked })}
                      />
                      Visível ao cidadão
                    </label>
                  </div>
                </div>
              );
            })}
          </div>
        </section>

        <section className={styles.panel} aria-labelledby="tpl-transitions">
          <div className={styles.panelHeader}>
            <h2 id="tpl-transitions" className={styles.panelTitle}>
              Transições ({form.transitions.length})
            </h2>
            {isAdmin ? (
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
              <div key={`${t.fromStepKey}-${t.key}-${index}`} className={styles.card}>
                <div className={styles.cardTop}>
                  <span className={styles.cardIndex}>
                    {t.label || t.key} ({t.fromStepKey} → {t.toStepKey})
                  </span>
                  {isAdmin ? (
                    <Button
                      variant="danger-outline"
                      size="sm"
                      onClick={() =>
                        updateForm((prev) => ({
                          ...prev,
                          transitions: prev.transitions.filter((_, i) => i !== index),
                        }))
                      }
                    >
                      Remover
                    </Button>
                  ) : null}
                </div>
                <div className={styles.rowGrid}>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`ttr-key-${index}`}>
                      Chave
                    </label>
                    <input
                      id={`ttr-key-${index}`}
                      className={styles.smallInput}
                      value={t.key}
                      disabled={!isAdmin}
                      onChange={(e) => updateTransition(index, { key: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`ttr-label-${index}`}>
                      Rótulo
                    </label>
                    <input
                      id={`ttr-label-${index}`}
                      className={styles.smallInput}
                      value={t.label}
                      disabled={!isAdmin}
                      onChange={(e) => updateTransition(index, { label: e.target.value })}
                    />
                  </div>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`ttr-from-${index}`}>
                      Origem
                    </label>
                    <select
                      id={`ttr-from-${index}`}
                      className={styles.smallSelect}
                      value={t.fromStepKey}
                      disabled={!isAdmin}
                      onChange={(e) => updateTransition(index, { fromStepKey: e.target.value })}
                    >
                      {form.steps.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`ttr-to-${index}`}>
                      Destino
                    </label>
                    <select
                      id={`ttr-to-${index}`}
                      className={styles.smallSelect}
                      value={t.toStepKey}
                      disabled={!isAdmin}
                      onChange={(e) => updateTransition(index, { toStepKey: e.target.value })}
                    >
                      {form.steps.map((s) => (
                        <option key={s.key} value={s.key}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className={styles.fieldLabel} htmlFor={`ttr-trigger-${index}`}>
                      Gatilho
                    </label>
                    <select
                      id={`ttr-trigger-${index}`}
                      className={styles.smallSelect}
                      value={t.trigger}
                      disabled={!isAdmin}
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
                </div>
                <div className={styles.checksRow}>
                  {WORKFLOW_TRANSITION_ACTORS.map((actor) => (
                    <label key={actor} className={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={t.allowedActors.includes(actor)}
                        disabled={!isAdmin}
                        onChange={() => toggleActor(index, actor)}
                      />
                      {WORKFLOW_TRANSITION_ACTOR_LABELS[actor]}
                    </label>
                  ))}
                </div>
                <div className={styles.checksRow}>
                  {REQUIREMENT_LABELS.map((req) => (
                    <label key={req.key} className={styles.checkLabel}>
                      <input
                        type="checkbox"
                        checked={t.requirements[req.key]}
                        disabled={!isAdmin}
                        onChange={() => toggleRequirement(index, req.key)}
                      />
                      {req.label}
                    </label>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
