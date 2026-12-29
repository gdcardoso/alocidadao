import { z } from 'zod';
import { departmentNameKey } from './workflow.js';

/**
 * Catálogo global de atividades (ver tasks/prd-catalogo-atividades). A atividade é o que o cidadão
 * escolhe no app; o problema específico é a opção do select obrigatório da abertura; o formulário
 * diz o que a abertura pede. Tudo é mantido só pela equipe Alô Cidadão.
 */

export const ZONES = ['urban', 'rural'] as const;
export type Zone = (typeof ZONES)[number];
export const ZONE_LABELS: Record<Zone, string> = { urban: 'Zona Urbana', rural: 'Zona Rural' };

export const ACTIVITY_MODES = ['request', 'link_only'] as const;
export type ActivityMode = (typeof ACTIVITY_MODES)[number];

export const FIELD_MODES = ['hidden', 'optional', 'required'] as const;
export type FieldMode = (typeof FIELD_MODES)[number];

export const FORM_FIELD_TYPES = ['yes_no', 'text', 'number', 'select', 'checkbox', 'link'] as const;
export type FormFieldType = (typeof FORM_FIELD_TYPES)[number];

export const FORM_FIELD_TYPE_LABELS: Record<FormFieldType, string> = {
  yes_no: 'Pergunta de sim/não',
  text: 'Texto curto',
  number: 'Número',
  select: 'Lista de opções',
  checkbox: 'Caixa de confirmação',
  link: 'Link',
};

/** Fotos da abertura: até 3 (o mesmo `MAX_PHOTOS_PER_REQUEST` de `schemas.ts`). */
export const FORM_PHOTOS_MAX = 3;
export const CATALOG_NAME_MAX = 80;
export const PROBLEM_NAME_MAX = 120;
export const FIELD_LABEL_MAX = 200;
export const FIELD_HELP_MAX = 300;
export const FORM_FIELDS_MAX = 20;
export const SELECT_OPTIONS_MIN = 2;
export const SELECT_OPTIONS_MAX = 20;
export const TEXT_FIELD_MAX = 500;
export const ACTIVITY_PROBLEMS_MAX = 30;
/** Raio de duplicidade: 0 desliga a verificação (Ouvidoria, Tributos…). */
export const ACTIVITY_CLUSTER_RADIUS_MAX_M = 1000;
export const LINK_URL_MAX = 500;
/** Descrição da abertura (mesmo limite de `createRequestInputSchema`). */
export const DESCRIPTION_MAX = 2000;

/**
 * Ícones das atividades, pelo nome em kebab-case do lucide. Todos existem em `lucide-react` (web) e
 * em `lucide-react-native` (app); web e app mantêm cada um o seu mapa de componentes.
 */
export const ACTIVITY_ICON_OPTIONS: readonly { key: string; label: string }[] = [
  { key: 'construction', label: 'Obra na via' },
  { key: 'lightbulb', label: 'Lâmpada' },
  { key: 'lamp', label: 'Luminária' },
  { key: 'cloud-rain-wind', label: 'Chuva' },
  { key: 'waves', label: 'Alagamento' },
  { key: 'droplet', label: 'Gota' },
  { key: 'droplets', label: 'Água' },
  { key: 'trash-2', label: 'Lixo' },
  { key: 'recycle', label: 'Reciclagem' },
  { key: 'truck', label: 'Caminhão' },
  { key: 'trees', label: 'Árvores' },
  { key: 'tree-pine', label: 'Pinheiro' },
  { key: 'shrub', label: 'Arbusto' },
  { key: 'leaf', label: 'Folha' },
  { key: 'flower-2', label: 'Flor' },
  { key: 'scissors', label: 'Tesoura' },
  { key: 'axe', label: 'Machado' },
  { key: 'shovel', label: 'Pá' },
  { key: 'pickaxe', label: 'Picareta' },
  { key: 'hammer', label: 'Martelo' },
  { key: 'hard-hat', label: 'Capacete' },
  { key: 'brick-wall', label: 'Muro' },
  { key: 'fence', label: 'Cerca' },
  { key: 'grip-horizontal', label: 'Grade' },
  { key: 'cylinder', label: 'Manilha' },
  { key: 'bridge', label: 'Ponte' },
  { key: 'mountain', label: 'Terreno' },
  { key: 'tractor', label: 'Trator' },
  { key: 'wheat', label: 'Plantação' },
  { key: 'milk', label: 'Leite' },
  { key: 'paw-print', label: 'Animal' },
  { key: 'dog', label: 'Cachorro' },
  { key: 'rat', label: 'Rato' },
  { key: 'bug', label: 'Inseto' },
  { key: 'flame', label: 'Fogo' },
  { key: 'sun', label: 'Sol' },
  { key: 'spray-can', label: 'Pichação' },
  { key: 'paintbrush', label: 'Pintura' },
  { key: 'megaphone', label: 'Denúncia' },
  { key: 'volume-2', label: 'Barulho' },
  { key: 'signpost', label: 'Placa' },
  { key: 'traffic-cone', label: 'Cone' },
  { key: 'route', label: 'Rota' },
  { key: 'footprints', label: 'Calçada' },
  { key: 'car-front', label: 'Carro (frente)' },
  { key: 'car', label: 'Carro' },
  { key: 'bus', label: 'Ônibus' },
  { key: 'fuel', label: 'Combustível' },
  { key: 'zap-off', label: 'Sem energia' },
  { key: 'stethoscope', label: 'Saúde' },
  { key: 'hospital', label: 'Hospital' },
  { key: 'pill', label: 'Remédio' },
  { key: 'syringe', label: 'Vacina' },
  { key: 'shield', label: 'Segurança' },
  { key: 'shield-check', label: 'Fiscalização' },
  { key: 'siren', label: 'Sirene' },
  { key: 'triangle-alert', label: 'Alerta' },
  { key: 'hand-heart', label: 'Assistência' },
  { key: 'users', label: 'Pessoas' },
  { key: 'house', label: 'Casa' },
  { key: 'store', label: 'Comércio' },
  { key: 'shopping-cart', label: 'Ambulante' },
  { key: 'school', label: 'Escola' },
  { key: 'building-2', label: 'Prédio' },
  { key: 'landmark', label: 'Prefeitura' },
  { key: 'file-search', label: 'Informação' },
  { key: 'file-text', label: 'Documento' },
  { key: 'receipt', label: 'Guia' },
  { key: 'wallet', label: 'Pagamento' },
  { key: 'hand-coins', label: 'Tributos' },
  { key: 'scale', label: 'Justiça' },
  { key: 'gavel', label: 'Lei' },
  { key: 'mailbox', label: 'Correio' },
  { key: 'message-square-heart', label: 'Elogio' },
  { key: 'package', label: 'Embalagem' },
  { key: 'info', label: 'Informação geral' },
  { key: 'circle-help', label: 'Dúvida' },
  { key: 'circle-ellipsis', label: 'Outro' },
];
export const ACTIVITY_ICON_KEYS: ReadonlySet<string> = new Set(
  ACTIVITY_ICON_OPTIONS.map((option) => option.key),
);

// ── Formulário ──

const label = z.string().trim().min(1).max(FIELD_LABEL_MAX);
const help = z.string().trim().max(FIELD_HELP_MAX).optional();
const fieldBase = { id: z.uuid(), label, help };

export const selectOptionSchema = z.object({
  id: z.uuid(),
  label: z.string().trim().min(1).max(PROBLEM_NAME_MAX),
  /** Escolher esta opção marca a solicitação com risco. */
  risk: z.boolean(),
});
export type SelectOption = z.infer<typeof selectOptionSchema>;

export const formFieldSchema = z.discriminatedUnion('type', [
  z.object({
    ...fieldBase,
    type: z.literal('yes_no'),
    required: z.boolean(),
    /** "Sim" nesta pergunta marca a solicitação com risco. */
    riskOnYes: z.boolean(),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('text'),
    required: z.boolean(),
    maxLength: z.number().int().min(1).max(TEXT_FIELD_MAX),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('number'),
    required: z.boolean(),
    min: z.number().optional(),
    max: z.number().optional(),
    unit: z.string().trim().min(1).max(30).optional(),
    integer: z.boolean(),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('select'),
    required: z.boolean(),
    options: z.array(selectOptionSchema).min(SELECT_OPTIONS_MIN).max(SELECT_OPTIONS_MAX),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('checkbox'),
    required: z.boolean(),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('link'),
  }),
]);
export type FormField = z.infer<typeof formFieldSchema>;

const photosRuleSchema = z.object({
  mode: z.enum(FIELD_MODES),
  min: z.number().int().min(0).max(FORM_PHOTOS_MAX),
  max: z.number().int().min(0).max(FORM_PHOTOS_MAX),
});

export const formDefinitionSchema = z
  .object({
    photos: photosRuleSchema,
    description: z.object({ mode: z.enum(FIELD_MODES) }),
    location: z.object({ mode: z.enum(['optional', 'required']) }),
    allowAnonymous: z.boolean(),
    fields: z.array(formFieldSchema).max(FORM_FIELDS_MAX),
  })
  .superRefine((form, ctx) => {
    const { photos } = form;
    if (photos.mode === 'hidden' && (photos.min !== 0 || photos.max !== 0)) {
      ctx.addIssue({ code: 'custom', message: 'photos_hidden_with_limits', path: ['photos'] });
    }
    if (photos.mode !== 'hidden' && photos.max < 1) {
      ctx.addIssue({ code: 'custom', message: 'photos_max_too_low', path: ['photos', 'max'] });
    }
    if (photos.min > photos.max) {
      ctx.addIssue({ code: 'custom', message: 'photos_min_above_max', path: ['photos', 'min'] });
    }
    if (photos.mode === 'required' && photos.min < 1) {
      ctx.addIssue({ code: 'custom', message: 'photos_required_without_min', path: ['photos'] });
    }
    if (photos.mode === 'optional' && photos.min !== 0) {
      ctx.addIssue({
        code: 'custom',
        message: 'photos_optional_with_min',
        path: ['photos', 'min'],
      });
    }
    const ids = new Set<string>();
    form.fields.forEach((field, index) => {
      if (ids.has(field.id)) {
        ctx.addIssue({ code: 'custom', message: 'duplicate_field_id', path: ['fields', index] });
      }
      ids.add(field.id);
      if (field.type === 'number' && field.min !== undefined && field.max !== undefined) {
        if (field.min > field.max) {
          ctx.addIssue({
            code: 'custom',
            message: 'number_min_above_max',
            path: ['fields', index],
          });
        }
      }
      if (field.type === 'select') {
        const optionIds = new Set<string>();
        const optionLabels = new Set<string>();
        field.options.forEach((option, optionIndex) => {
          const key = catalogNameKey(option.label);
          if (optionIds.has(option.id) || optionLabels.has(key)) {
            ctx.addIssue({
              code: 'custom',
              message: 'duplicate_option',
              path: ['fields', index, 'options', optionIndex],
            });
          }
          optionIds.add(option.id);
          optionLabels.add(key);
        });
      }
    });
  });
export type FormDefinition = z.infer<typeof formDefinitionSchema>;

/** O formulário como o app do cidadão o recebe: sem marcas de risco, com a URL dos links. */
export type CitizenFormField =
  | Omit<Extract<FormField, { type: 'yes_no' }>, 'riskOnYes'>
  | Exclude<FormField, { type: 'yes_no' | 'select' | 'link' }>
  | (Omit<Extract<FormField, { type: 'select' }>, 'options'> & {
      options: { id: string; label: string }[];
    })
  | (Extract<FormField, { type: 'link' }> & { url: string });

export type CitizenForm = Omit<FormDefinition, 'fields'> & { fields: CitizenFormField[] };

const citizenFormFieldSchema = z.union([
  z.object({ ...fieldBase, type: z.literal('yes_no'), required: z.boolean() }),
  z.object({
    ...fieldBase,
    type: z.literal('text'),
    required: z.boolean(),
    maxLength: z.number().int(),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('number'),
    required: z.boolean(),
    min: z.number().optional(),
    max: z.number().optional(),
    unit: z.string().optional(),
    integer: z.boolean(),
  }),
  z.object({
    ...fieldBase,
    type: z.literal('select'),
    required: z.boolean(),
    options: z.array(z.object({ id: z.uuid(), label: z.string() })),
  }),
  z.object({ ...fieldBase, type: z.literal('checkbox'), required: z.boolean() }),
  z.object({ ...fieldBase, type: z.literal('link'), url: z.url() }),
]);

export const citizenFormSchema = z.object({
  photos: photosRuleSchema,
  description: z.object({ mode: z.enum(FIELD_MODES) }),
  location: z.object({ mode: z.enum(['optional', 'required']) }),
  allowAnonymous: z.boolean(),
  fields: z.array(citizenFormFieldSchema),
});

/** URL aceita num campo de link: só https, até `LINK_URL_MAX`. */
export const linkUrlSchema = z.url({ protocol: /^https$/ }).max(LINK_URL_MAX);

/**
 * Formulário do cidadão: tira as marcas de risco e resolve os links com as URLs da prefeitura.
 * Link sem URL cadastrada fica de fora (RF-24).
 */
export function toCitizenForm(
  form: FormDefinition,
  linkUrls: Readonly<Record<string, string>>,
): CitizenForm {
  const fields: CitizenFormField[] = [];
  for (const field of form.fields) {
    if (field.type === 'link') {
      const url = linkUrls[field.id];
      if (url) fields.push({ ...field, url });
    } else if (field.type === 'yes_no') {
      const { riskOnYes: _risk, ...rest } = field;
      fields.push(rest);
    } else if (field.type === 'select') {
      fields.push({
        ...field,
        options: field.options.map(({ id, label: optionLabel }) => ({ id, label: optionLabel })),
      });
    } else {
      fields.push(field);
    }
  }
  return { ...form, fields };
}

/**
 * A atividade aparece no app: "só link" sem nenhum link com URL não aparece (RF-24). Recebe o
 * formulário já resolvido por `toCitizenForm`, que tira os links sem URL.
 */
export function citizenActivityVisible(activity: {
  mode: ActivityMode;
  form: { fields: readonly { type: FormFieldType }[] };
}): boolean {
  return activity.mode !== 'link_only' || activity.form.fields.some((f) => f.type === 'link');
}

/** Ids dos campos de link do formulário (as chaves aceitas em `link_urls`). */
export function linkFieldIds(form: FormDefinition): string[] {
  return form.fields.filter((field) => field.type === 'link').map((field) => field.id);
}

// ── Abertura ──

export const PROBLEM_OTHER = 'other' as const;

export const formAnswerValueSchema = z.union([
  z.boolean(),
  z.number(),
  z.string().max(TEXT_FIELD_MAX),
]);
export type FormAnswerValue = z.infer<typeof formAnswerValueSchema>;
export const formAnswersSchema = z.record(z.uuid(), formAnswerValueSchema);
export type FormAnswers = z.infer<typeof formAnswersSchema>;

export type OpeningErrorCode =
  | 'required'
  | 'invalid'
  | 'not_allowed'
  | 'too_few'
  | 'too_many'
  | 'out_of_range'
  | 'too_long'
  | 'unknown';

export const OPENING_ERROR_CODES = [
  'required',
  'invalid',
  'not_allowed',
  'too_few',
  'too_many',
  'out_of_range',
  'too_long',
  'unknown',
] as const satisfies readonly OpeningErrorCode[];

export interface OpeningError {
  /** `problem`, `description`, `photos`, `anonymous` ou o id do campo extra. */
  field: string;
  code: OpeningErrorCode;
}

/** Campo recusado na abertura (422 `form_invalid`). */
export const openingErrorSchema = z.object({
  field: z.string(),
  code: z.enum(OPENING_ERROR_CODES),
});

/** Campo extra no formato mínimo que a validação precisa (o do backoffice ou o do cidadão). */
type ValidatedField =
  | { id: string; type: 'yes_no' | 'checkbox'; required: boolean }
  | { id: string; type: 'text'; required: boolean; maxLength: number }
  | { id: string; type: 'number'; required: boolean; min?: number; max?: number; integer: boolean }
  | { id: string; type: 'select'; required: boolean; options: readonly { id: string }[] }
  | { id: string; type: 'link' };

export interface OpeningForm {
  photos: { mode: FieldMode; min: number; max: number };
  description: { mode: FieldMode };
  allowAnonymous: boolean;
  fields: readonly ValidatedField[];
}

export interface OpeningInput {
  form: OpeningForm;
  problems: readonly { id: string }[];
  allowOther: boolean;
  /** Id do problema, `PROBLEM_OTHER` ou nada (app antigo / não escolhido). */
  problemId: string | undefined;
  description: string | undefined;
  photoCount: number;
  answers: Readonly<Record<string, unknown>> | undefined;
  anonymous: boolean | undefined;
}

export type OpeningValidation =
  { ok: true; values: Record<string, FormAnswerValue> } | { ok: false; errors: OpeningError[] };

/** Descrição exigida: pelo formulário, ou porque o cidadão escolheu "Outro" (RF-19). */
export function descriptionRequired(form: OpeningForm, problemId: string | undefined): boolean {
  return form.description.mode === 'required' || problemId === PROBLEM_OTHER;
}

/** A descrição aparece: o formulário não a esconde, ou "Outro" foi escolhido. */
export function descriptionVisible(form: OpeningForm, problemId: string | undefined): boolean {
  return form.description.mode !== 'hidden' || problemId === PROBLEM_OTHER;
}

/** Opção que já vem marcada no select: só quando há um problema e "Outro" está desligado. */
export function preselectedProblem(
  problems: readonly { id: string }[],
  allowOther: boolean,
): string | undefined {
  return problems.length === 1 && !allowOther ? problems[0]?.id : undefined;
}

function validateField(field: ValidatedField, raw: unknown): OpeningErrorCode | 'skip' | null {
  if (field.type === 'link') return raw === undefined ? 'skip' : 'unknown';
  const empty =
    raw === undefined ||
    raw === null ||
    (typeof raw === 'string' && raw.trim() === '') ||
    (field.type === 'checkbox' && raw === false);
  if (empty) return field.required ? 'required' : 'skip';
  switch (field.type) {
    case 'yes_no':
    case 'checkbox':
      return typeof raw === 'boolean' ? null : 'invalid';
    case 'text':
      if (typeof raw !== 'string') return 'invalid';
      return raw.trim().length > field.maxLength ? 'too_long' : null;
    case 'number':
      if (typeof raw !== 'number' || !Number.isFinite(raw)) return 'invalid';
      if (field.integer && !Number.isInteger(raw)) return 'invalid';
      if (field.min !== undefined && raw < field.min) return 'out_of_range';
      if (field.max !== undefined && raw > field.max) return 'out_of_range';
      return null;
    case 'select':
      if (typeof raw !== 'string') return 'invalid';
      return field.options.some((option) => option.id === raw) ? null : 'invalid';
  }
}

/**
 * Confere a abertura contra a atividade e o formulário: o mesmo código roda no app (erro no campo
 * antes do envio) e na API (garantia). Devolve os valores normalizados dos campos extras.
 */
export function validateOpening(input: OpeningInput): OpeningValidation {
  const { form } = input;
  const errors: OpeningError[] = [];

  const problemId = input.problemId;
  if (problemId === undefined || problemId === '') {
    errors.push({ field: 'problem', code: 'required' });
  } else if (problemId === PROBLEM_OTHER) {
    if (!input.allowOther) errors.push({ field: 'problem', code: 'not_allowed' });
  } else if (!input.problems.some((problem) => problem.id === problemId)) {
    errors.push({ field: 'problem', code: 'invalid' });
  }

  const description = input.description?.trim() ?? '';
  if (description.length > DESCRIPTION_MAX) {
    errors.push({ field: 'description', code: 'too_long' });
  } else if (description === '' && descriptionRequired(form, problemId)) {
    errors.push({ field: 'description', code: 'required' });
  } else if (description !== '' && !descriptionVisible(form, problemId)) {
    errors.push({ field: 'description', code: 'not_allowed' });
  }

  const { photos } = form;
  if (photos.mode === 'hidden' && input.photoCount > 0) {
    errors.push({ field: 'photos', code: 'not_allowed' });
  } else if (input.photoCount < photos.min) {
    errors.push({ field: 'photos', code: input.photoCount === 0 ? 'required' : 'too_few' });
  } else if (input.photoCount > photos.max) {
    errors.push({ field: 'photos', code: 'too_many' });
  }

  if (input.anonymous && !form.allowAnonymous) {
    errors.push({ field: 'anonymous', code: 'not_allowed' });
  }

  const answers = input.answers ?? {};
  const known = new Set(form.fields.map((field) => field.id));
  for (const key of Object.keys(answers)) {
    if (!known.has(key)) errors.push({ field: key, code: 'unknown' });
  }
  const values: Record<string, FormAnswerValue> = {};
  for (const field of form.fields) {
    const raw = answers[field.id];
    const result = validateField(field, raw);
    if (result === 'skip') continue;
    if (result) {
      errors.push({ field: field.id, code: result });
      continue;
    }
    values[field.id] =
      typeof raw === 'string' ? raw.trim() : (raw as Exclude<FormAnswerValue, string>);
  }

  return errors.length > 0 ? { ok: false, errors } : { ok: true, values };
}

// ── Cópia gravada na solicitação (RF-20) ──

export const requestProblemSnapshotSchema = z.object({
  id: z.uuid().nullable(),
  name: z.string(),
  risk: z.boolean(),
  other: z.boolean(),
});
export type RequestProblemSnapshot = z.infer<typeof requestProblemSnapshotSchema>;

export const requestFormSnapshotSchema = z.object({
  formId: z.uuid(),
  formName: z.string(),
  fields: z.array(formFieldSchema),
  values: z.record(
    z.string(),
    z.object({ value: formAnswerValueSchema, triggersRisk: z.boolean() }),
  ),
});
export type RequestFormSnapshot = z.infer<typeof requestFormSnapshotSchema>;

/** Rótulo do problema "Outro" na cópia e nas telas. */
export const PROBLEM_OTHER_LABEL = 'Outro';

/** Cópia do problema escolhido (o risco é o do catálogo no momento da abertura). */
export function problemSnapshot(
  problem: { id: string; name: string; risk: boolean } | typeof PROBLEM_OTHER,
): RequestProblemSnapshot {
  if (problem === PROBLEM_OTHER) {
    return { id: null, name: PROBLEM_OTHER_LABEL, risk: false, other: true };
  }
  return { id: problem.id, name: problem.name, risk: problem.risk, other: false };
}

/** A resposta marca risco: "Sim" em pergunta de risco ou opção de risco escolhida (RF-33). */
export function answerTriggersRisk(field: FormField, value: FormAnswerValue): boolean {
  if (field.type === 'yes_no') return field.riskOnYes && value === true;
  if (field.type === 'select') {
    return field.options.some((option) => option.id === value && option.risk);
  }
  return false;
}

/** Cópia do formulário e das respostas, como eram na abertura. */
export function formSnapshot(
  form: { id: string; name: string; definition: FormDefinition },
  values: Readonly<Record<string, FormAnswerValue>>,
): RequestFormSnapshot {
  const snapshotValues: RequestFormSnapshot['values'] = {};
  for (const field of form.definition.fields) {
    const value = values[field.id];
    if (value === undefined) continue;
    snapshotValues[field.id] = { value, triggersRisk: answerTriggersRisk(field, value) };
  }
  return {
    formId: form.id,
    formName: form.name,
    fields: form.definition.fields,
    values: snapshotValues,
  };
}

/** Mesma regra de `requests.has_risk` para o problema e as respostas da cópia. */
export function snapshotHasRisk(
  problem: RequestProblemSnapshot | null | undefined,
  form: RequestFormSnapshot | null | undefined,
): boolean {
  if (problem?.risk) return true;
  return Object.values(form?.values ?? {}).some((item) => item.triggersRisk);
}

/**
 * Resposta pronta para exibir (painel, app do agente, histórico), na ordem do formulário. Link e
 * campos sem resposta ficam de fora.
 */
export interface DisplayedAnswer {
  fieldId: string;
  label: string;
  type: Exclude<FormFieldType, 'link'>;
  display: string;
  risk: boolean;
}

function formatNumber(value: number): string {
  return value.toLocaleString('pt-BR');
}

export function displayAnswers(form: RequestFormSnapshot | null | undefined): DisplayedAnswer[] {
  if (!form) return [];
  const result: DisplayedAnswer[] = [];
  for (const field of form.fields) {
    if (field.type === 'link') continue;
    const item = form.values[field.id];
    if (!item) continue;
    const { value } = item;
    let display: string;
    switch (field.type) {
      case 'yes_no':
        display = value === true ? 'Sim' : 'Não';
        break;
      case 'checkbox':
        display = value === true ? 'Confirmado' : 'Não confirmado';
        break;
      case 'number':
        display =
          typeof value === 'number'
            ? `${formatNumber(value)}${field.unit ? ` ${field.unit}` : ''}`
            : String(value);
        break;
      case 'select':
        display = field.options.find((option) => option.id === value)?.label ?? String(value);
        break;
      case 'text':
        display = String(value);
        break;
    }
    result.push({
      fieldId: field.id,
      label: field.label,
      type: field.type,
      display,
      risk: item.triggersRisk,
    });
  }
  return result;
}

// ── Respostas antigas (perguntas de sim/não da categoria, #11) ──

/**
 * Pergunta e resposta como eram na abertura, gravadas em `requests.extra.answers` antes do catálogo
 * de atividades. Só se lê: a abertura nova grava `extra.problem` e `extra.form`.
 */
export const answerSnapshotSchema = z.object({
  questionId: z.uuid(),
  text: z.string(),
  risk: z.boolean(),
  answer: z.boolean(),
});
export type AnswerSnapshot = z.infer<typeof answerSnapshotSchema>;

// ── Problema e respostas para exibir (painel, agente e histórico do cidadão) ──

export const ANSWER_VIEW_TYPES = ['yes_no', 'text', 'number', 'select', 'checkbox'] as const;

/** Resposta pronta para mostrar, com a marca de risco (painel e agente). */
export const requestAnswerViewSchema = z.object({
  label: z.string(),
  type: z.enum(ANSWER_VIEW_TYPES),
  display: z.string(),
  risk: z.boolean(),
});
export type RequestAnswerView = z.infer<typeof requestAnswerViewSchema>;

/** A mesma resposta para o cidadão: sem a marca de risco. */
export const citizenAnswerViewSchema = requestAnswerViewSchema.omit({ risk: true });
export type CitizenAnswerView = z.infer<typeof citizenAnswerViewSchema>;

/** Problema escolhido na abertura; `other` quando foi "Outro". */
export const requestProblemViewSchema = z.object({ name: z.string(), other: z.boolean() });
export type RequestProblemView = z.infer<typeof requestProblemViewSchema>;

/** O que `requests.extra` guarda (cópia da abertura); campos ausentes nas solicitações antigas. */
export interface RequestExtra {
  answers?: readonly AnswerSnapshot[] | null;
  problem?: RequestProblemSnapshot | null;
  form?: RequestFormSnapshot | null;
}

/**
 * Problema e respostas da solicitação como eram na abertura. As perguntas de sim/não antigas
 * (#11) entram como respostas de sim/não, antes das do formulário.
 */
export function requestOpeningView(extra: RequestExtra | null | undefined): {
  problem: RequestProblemView | null;
  answers: RequestAnswerView[];
} {
  const legacy: RequestAnswerView[] = (extra?.answers ?? []).map((item) => ({
    label: item.text,
    type: 'yes_no',
    display: item.answer ? 'Sim' : 'Não',
    risk: item.risk && item.answer,
  }));
  const current: RequestAnswerView[] = displayAnswers(extra?.form).map((answer) => ({
    label: answer.label,
    type: answer.type,
    display: answer.display,
    risk: answer.risk,
  }));
  const problem = extra?.problem ? { name: extra.problem.name, other: extra.problem.other } : null;
  return { problem, answers: [...legacy, ...current] };
}

/** Rótulo do cidadão que pediu anonimato, no lugar do nome (RF-32). */
export const ANONYMOUS_CITIZEN_LABEL = 'Cidadão anônimo';

// ── Nomes ──

/**
 * Chave de comparação dos nomes do catálogo: a mesma de `department_name_key` no banco (colunas
 * `name_key`): minúsculas, sem acentos do português, espaços colapsados.
 */
export function catalogNameKey(name: string): string {
  return departmentNameKey(name);
}
