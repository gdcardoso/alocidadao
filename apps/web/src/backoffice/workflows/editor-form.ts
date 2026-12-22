import { ApiError } from '@alocidadao/api-client';
import {
  PANEL_TRANSITION_KEYS,
  WORKFLOW_DAYS_MAX,
  WORKFLOW_DAYS_MIN,
  WORKFLOW_DESCRIPTION_MAX,
  WORKFLOW_ITEM_TEXT_MAX,
  WORKFLOW_KEY_MAX_LENGTH,
  WORKFLOW_KEY_MIN_LENGTH,
  WORKFLOW_NAME_MAX,
  WORKFLOW_STATION_ROLE_MAX,
  WORKFLOW_TEXT_MIN,
  buildWorkflowKey,
  findGraphStructureIssues,
  isPanelTransitionKey,
  type PanelTransitionKey,
  workflowDraftSaveBodySchema,
  workflowTemplateDefinitionSchema,
  type WorkflowDraftSaveBody,
  type WorkflowStepInput,
  type WorkflowTemplateDefinition,
  type WorkflowTemplateStep,
  type WorkflowTransitionInput,
  type WorkflowValidationIssue,
} from '@alocidadao/shared';

/**
 * Item do formulário. `uid` é a `key` do React do cartão: a chave interna muda enquanto a pessoa
 * digita o nome de um item novo e não pode ser usada para isso. `keyLocked` marca o item que veio
 * do servidor: a chave dele nunca é regenerada, porque o painel e o motor dependem de chaves fixas.
 */
export type FormItem<T> = T & {
  uid: string;
  keyLocked: boolean;
  /**
   * Só em transição nova: ação do painel escolhida. Ela fixa a chave reservada que o botão
   * próprio do painel procura; sem ação, a chave sai do rótulo e nunca é uma das reservadas.
   */
  panelAction?: PanelTransitionKey | null;
};

interface KeyedStep {
  key: string;
  name: string;
}

interface KeyedTransition {
  key: string;
  label: string;
  fromStepKey: string;
  toStepKey: string;
}

/** Etapas e transições do formulário, nos dois editores (workflow da prefeitura e template). */
export interface FormGraph<S extends KeyedStep, T extends KeyedTransition> {
  steps: FormItem<S>[];
  transitions: FormItem<T>[];
}

export interface DraftFormState extends FormGraph<WorkflowStepInput, WorkflowTransitionInput> {
  name: string;
  description: string;
}

export type TemplateGraphState = FormGraph<WorkflowTemplateStep, WorkflowTransitionInput>;

export function newUid(): string {
  return crypto.randomUUID();
}

/** Item carregado do servidor: chave travada. Sem `uid` (template), nasce um novo. */
export function lockedFormItem<T>(item: T, uid: string = newUid()): FormItem<T> {
  return { ...item, uid, keyLocked: true };
}

/** Tira o que só existe no formulário antes de mandar o item para a API. */
export function stripFormMeta<T>(item: FormItem<T>): T {
  const { uid: _uid, keyLocked: _keyLocked, panelAction: _panelAction, ...rest } = item;
  return rest as T;
}

function stepKeyFor(steps: readonly KeyedStep[], name: string): string {
  return buildWorkflowKey({
    source: name,
    takenKeys: steps.map((s) => s.key),
    fallbackPrefix: 'etapa',
  });
}

/**
 * Chave da transição nova. Com ação do painel, é a chave reservada dela (se já houver outra igual
 * na mesma origem, vira problema ao salvar). Sem ação, sai do rótulo, é única entre as que saem da
 * mesma etapa e nunca é reservada, para não ligar ao painel sem querer.
 */
function transitionKeyFor(
  transitions: readonly KeyedTransition[],
  item: Pick<FormItem<KeyedTransition>, 'label' | 'fromStepKey' | 'panelAction'>,
): string {
  if (item.panelAction) return item.panelAction;
  const sameOrigin = transitions.filter((t) => t.fromStepKey === item.fromStepKey);
  return buildWorkflowKey({
    source: item.label,
    takenKeys: [...sameOrigin.map((t) => t.key), ...PANEL_TRANSITION_KEYS],
    fallbackPrefix: 'acao',
  });
}

/** Ação do painel da transição: a escolhida (item novo) ou a que a chave salva já indica. */
export function panelActionOf(item: FormItem<KeyedTransition>): PanelTransitionKey | null {
  if (!item.keyLocked) return item.panelAction ?? null;
  return isPanelTransitionKey(item.key) ? item.key : null;
}

/** Liga ou desliga a transição nova de um botão do painel; transição salva não muda. */
export function setPanelAction<T extends KeyedTransition>(
  transitions: FormItem<T>[],
  index: number,
  action: PanelTransitionKey | null,
): FormItem<T>[] {
  const target = transitions[index];
  if (!target || target.keyLocked) return transitions;
  const next: FormItem<T> = { ...target, panelAction: action };
  next.key = transitionKeyFor(
    transitions.filter((_, i) => i !== index),
    next,
  );
  return transitions.map((t, i) => (i === index ? next : t));
}

/** Etapa nova, com a chave gerada do nome e livre entre as etapas do formulário. */
export function newStepItem<S extends KeyedStep>(
  steps: readonly KeyedStep[],
  fields: Omit<S, 'key'>,
): FormItem<S> {
  const key = stepKeyFor(steps, fields.name);
  return { ...fields, key, uid: newUid(), keyLocked: false } as FormItem<S>;
}

/** Transição nova, com a chave gerada do rótulo e livre entre as que saem da mesma etapa. */
export function newTransitionItem<T extends KeyedTransition>(
  transitions: readonly KeyedTransition[],
  fields: Omit<T, 'key'>,
): FormItem<T> {
  const key = transitionKeyFor(transitions, fields);
  return { ...fields, key, uid: newUid(), keyLocked: false } as FormItem<T>;
}

/**
 * Renomeia a etapa. Se ela ainda não foi salva, a chave acompanha o nome e as transições que
 * apontam para ela passam a usar a chave nova.
 */
export function renameStep<S extends KeyedStep, T extends KeyedTransition>(
  graph: FormGraph<S, T>,
  index: number,
  name: string,
): FormGraph<S, T> {
  const target = graph.steps[index];
  if (!target) return graph;
  const others = graph.steps.filter((_, i) => i !== index);
  const key = target.keyLocked ? target.key : stepKeyFor(others, name);
  const steps = graph.steps.map((s, i) => (i === index ? { ...s, name, key } : s));
  if (key === target.key) return { steps, transitions: graph.transitions };
  const transitions = graph.transitions.map((t) => ({
    ...t,
    fromStepKey: t.fromStepKey === target.key ? key : t.fromStepKey,
    toStepKey: t.toStepKey === target.key ? key : t.toStepKey,
  }));
  return { steps, transitions };
}

/**
 * Altera a transição. Se ela ainda não foi salva e mudou o rótulo ou a origem, a chave é gerada de
 * novo no escopo da origem atual. Transição salva mantém a chave, mesmo se colidir (vira problema
 * ao salvar).
 */
export function patchTransition<T extends KeyedTransition>(
  transitions: FormItem<T>[],
  index: number,
  patch: Partial<T>,
): FormItem<T>[] {
  const target = transitions[index];
  if (!target) return transitions;
  const next: FormItem<T> = { ...target, ...patch };
  const affectsKey = patch.label !== undefined || patch.fromStepKey !== undefined;
  if (!target.keyLocked && affectsKey) {
    next.key = transitionKeyFor(
      transitions.filter((_, i) => i !== index),
      next,
    );
  }
  return transitions.map((t, i) => (i === index ? next : t));
}

/** Corpo do PUT do rascunho, na ordem em que as etapas e transições aparecem no editor. */
export function toDraftSaveBody(form: DraftFormState): WorkflowDraftSaveBody {
  return {
    name: form.name.trim(),
    description: form.description.trim() || null,
    ...toOrderedGraph(form),
  };
}

/** Definição enviada ao publicar uma versão de template. */
export function toTemplateDefinition(graph: TemplateGraphState): WorkflowTemplateDefinition {
  return toOrderedGraph(graph);
}

function toOrderedGraph<S extends KeyedStep, T extends KeyedTransition>(graph: FormGraph<S, T>) {
  return {
    steps: graph.steps.map((s, index) => ({ ...stripFormMeta(s), sortOrder: index })),
    transitions: graph.transitions.map((t, index) => ({ ...stripFormMeta(t), sortOrder: index })),
  };
}

// ── Problemas em frases para quem edita ────────────────────────────────────

const KEY_RULE = `use letras minúsculas, números e "_", começando por letra (${WORKFLOW_KEY_MIN_LENGTH} a ${WORKFLOW_KEY_MAX_LENGTH} caracteres)`;
const INVALID_VALUE = 'há um valor inválido neste item.';
const INVALID_ROOT = 'Há um valor inválido no formulário. Confira os campos.';

const textRange = (max: number) => `use de ${WORKFLOW_TEXT_MIN} a ${max} caracteres`;
const DAYS_RANGE = `use um número inteiro de ${WORKFLOW_DAYS_MIN} a ${WORKFLOW_DAYS_MAX}`;

const STEP_FIELD_MESSAGES: Record<string, string> = {
  key: `chave interna: ${KEY_RULE}.`,
  name: `nome exibido: ${textRange(WORKFLOW_ITEM_TEXT_MAX)}.`,
  slaDays: `prazo: ${DAYS_RANGE} dias.`,
  departmentId: 'secretaria inválida.',
  stationRole: `papel da secretaria: ${textRange(WORKFLOW_STATION_ROLE_MAX)}.`,
  stepType: 'tipo de etapa inválido.',
  publicStatus: 'situação mostrada ao cidadão inválida.',
};

const TRANSITION_FIELD_MESSAGES: Record<string, string> = {
  key: `chave: ${KEY_RULE}.`,
  label: `rótulo do botão: ${textRange(WORKFLOW_ITEM_TEXT_MAX)}.`,
  fromStepKey: 'etapa de origem inválida.',
  toStepKey: 'etapa de destino inválida.',
  autoAfterDays: `dias para a ação automática: ${DAYS_RANGE}.`,
  allowedActors: 'escolha ao menos um perfil autorizado.',
  trigger: 'gatilho inválido.',
};

const ROOT_MESSAGES: Record<string, string> = {
  name: `Nome do workflow: ${textRange(WORKFLOW_NAME_MAX)}.`,
  description: `Descrição: use no máximo ${WORKFLOW_DESCRIPTION_MAX} caracteres.`,
  steps: 'Inclua ao menos uma etapa.',
};

type AnyGraph = FormGraph<KeyedStep, KeyedTransition>;

function itemLabel(kind: 'Etapa' | 'Transição', index: number, name: string | undefined): string {
  const trimmed = name?.trim();
  return trimmed ? `${kind} ${index + 1} ("${trimmed}")` : `${kind} ${index + 1}`;
}

function stepLabel(graph: AnyGraph, index: number): string {
  return itemLabel('Etapa', index, graph.steps[index]?.name);
}

function transitionLabel(graph: AnyGraph, index: number): string {
  return itemLabel('Transição', index, graph.transitions[index]?.label);
}

function describeSchemaIssue(graph: AnyGraph, path: readonly PropertyKey[]): string {
  const [section, index, field] = path;
  if (typeof index !== 'number') return ROOT_MESSAGES[String(section)] ?? INVALID_ROOT;
  if (section === 'steps') {
    return `${stepLabel(graph, index)}: ${STEP_FIELD_MESSAGES[String(field)] ?? INVALID_VALUE}`;
  }
  return `${transitionLabel(graph, index)}: ${TRANSITION_FIELD_MESSAGES[String(field)] ?? INVALID_VALUE}`;
}

/**
 * Problema estrutural (chave repetida ou etapa inexistente) citando o cartão como a tela mostra.
 * Vale para a conferência local e para o 422 da API, que usam a mesma `findGraphStructureIssues`
 * sobre o corpo na ordem do formulário. Sem a posição do item, fica a frase do shared.
 */
export function describeStructureIssue(graph: AnyGraph, issue: WorkflowValidationIssue): string {
  const { code, stepIndex, transitionIndex, firstIndex } = issue;
  if (code === 'duplicate_step_key' && stepIndex !== undefined && firstIndex !== undefined) {
    return `${stepLabel(graph, stepIndex)}: tem a mesma chave interna da ${stepLabel(graph, firstIndex)}. Remova uma das duas.`;
  }
  if (transitionIndex === undefined) return issue.message;
  const label = transitionLabel(graph, transitionIndex);
  if (code === 'duplicate_transition_key' && firstIndex !== undefined) {
    return `${label}: tem a mesma chave da ${transitionLabel(graph, firstIndex)}, que sai da mesma etapa. Troque a etapa de origem, a ação do painel ou remova uma das duas.`;
  }
  if (code === 'unknown_step_ref' && issue.missingRef) {
    const side = issue.missingRef === 'origin' ? 'origem' : 'destino';
    return `${label}: a etapa de ${side} não existe mais. Escolha outra.`;
  }
  return issue.message;
}

interface GraphBody {
  steps: KeyedStep[];
  transitions: KeyedTransition[];
}

interface GraphSchema {
  safeParse(
    value: unknown,
  ): { success: true } | { success: false; error: { issues: { path: PropertyKey[] }[] } };
}

function collectProblems(graph: AnyGraph, body: GraphBody, schema: GraphSchema): string[] {
  const problems = new Set<string>();
  const parsed = schema.safeParse(body);
  if (!parsed.success) {
    for (const issue of parsed.error.issues) problems.add(describeSchemaIssue(graph, issue.path));
  }
  for (const issue of findGraphStructureIssues(body.steps, body.transitions)) {
    problems.add(describeStructureIssue(graph, issue));
  }
  return [...problems];
}

/**
 * O que impede gravar o rascunho: campos fora do formato, chaves repetidas e transições apontando
 * para etapa inexistente. Vazio quando dá para salvar.
 */
export function findDraftProblems(form: DraftFormState): string[] {
  return collectProblems(form, toDraftSaveBody(form), workflowDraftSaveBodySchema);
}

/** O mesmo para a versão de template, antes de publicar. */
export function findTemplateProblems(graph: TemplateGraphState): string[] {
  return collectProblems(graph, toTemplateDefinition(graph), workflowTemplateDefinitionSchema);
}

/** Falha de salvar detectada antes de chamar a API. */
export class DraftProblemsError extends Error {
  readonly problems: string[];

  constructor(problems: string[]) {
    super('draft_has_problems');
    this.problems = problems;
  }
}

const NAME_TAKEN_PROBLEM =
  'Nome do workflow: já existe outro workflow com este nome nesta prefeitura. Escolha outro nome.';

/**
 * Problemas legíveis de uma falha ao salvar o rascunho, ou `null` se a falha não diz o motivo.
 * `graph` é o formulário que foi enviado: com ele, os problemas da API citam o cartão.
 */
export function draftSaveProblems(error: unknown, graph: AnyGraph): string[] | null {
  if (error instanceof DraftProblemsError) return error.problems;
  if (!(error instanceof ApiError)) return null;
  const code = (error.body as { code?: unknown } | null)?.code;
  if (error.status === 409 && code === 'workflow_name_taken') return [NAME_TAKEN_PROBLEM];
  if (error.status !== 422) return null;
  const body = error.body as { code?: unknown; issues?: WorkflowValidationIssue[] } | null;
  if (body?.code !== 'invalid_step_reference') return null;
  const messages = (body.issues ?? []).map((issue) => describeStructureIssue(graph, issue));
  return messages.length > 0
    ? messages
    : ['Há chaves de etapa repetidas ou transições apontando para etapa inexistente.'];
}
