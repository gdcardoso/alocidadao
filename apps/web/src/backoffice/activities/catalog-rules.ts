import {
  catalogNameKey,
  FORM_PHOTOS_MAX,
  formDefinitionSchema,
  SELECT_OPTIONS_MIN,
  type FieldMode,
  type FormDefinition,
  type FormField,
  type FormFieldType,
} from '@alocidadao/shared';

const newId = () => crypto.randomUUID();

/** Move o item `index` uma posição para cima (-1) ou para baixo (+1); fora da lista, nada muda. */
export function moveItem<T>(list: readonly T[], index: number, delta: -1 | 1): T[] {
  const target = index + delta;
  if (index < 0 || index >= list.length || target < 0 || target >= list.length) return [...list];
  const next = [...list];
  [next[index], next[target]] = [next[target]!, next[index]!];
  return next;
}

// ── Formulário ──

/** Formulário novo: fotos e descrição opcionais, localização obrigatória, sem campos extras. */
export function emptyFormDefinition(): FormDefinition {
  return {
    photos: { mode: 'optional', min: 0, max: FORM_PHOTOS_MAX },
    description: { mode: 'optional' },
    location: { mode: 'required' },
    allowAnonymous: false,
    fields: [],
  };
}

type PhotoRule = FormDefinition['photos'];

/**
 * Troca o modo das fotos mantendo o mínimo e o máximo coerentes: oculta zera os dois; opcional
 * não tem mínimo; obrigatória pede ao menos uma. O máximo nunca fica abaixo do mínimo.
 */
export function withPhotoMode(rule: PhotoRule, mode: FieldMode): PhotoRule {
  if (mode === 'hidden') return { mode, min: 0, max: 0 };
  const max = Math.max(rule.max, 1);
  if (mode === 'optional') return { mode, min: 0, max };
  const min = Math.max(rule.min, 1);
  return { mode, min, max: Math.max(max, min) };
}

/**
 * Muda o mínimo (só nas obrigatórias) ou o máximo, entre 1 e o teto; o outro acompanha para não
 * cruzar. Fotos ocultas não têm limite.
 */
export function withPhotoLimit(rule: PhotoRule, which: 'min' | 'max', value: number): PhotoRule {
  if (rule.mode === 'hidden' || !Number.isFinite(value)) return rule;
  const limit = Math.min(FORM_PHOTOS_MAX, Math.max(1, Math.round(value)));
  if (which === 'min') {
    return rule.mode === 'required'
      ? { ...rule, min: limit, max: Math.max(rule.max, limit) }
      : rule;
  }
  return { ...rule, max: limit, min: Math.min(rule.min, limit) };
}

/** Campo extra novo, do tipo escolhido, com rótulo vazio para preencher. */
export function newField(type: FormFieldType): FormField {
  const base = { id: newId(), label: '' };
  switch (type) {
    case 'yes_no':
      return { ...base, type, required: true, riskOnYes: false };
    case 'text':
      return { ...base, type, required: false, maxLength: 200 };
    case 'number':
      return { ...base, type, required: false, integer: true };
    case 'select':
      return {
        ...base,
        type,
        required: true,
        options: [
          { id: newId(), label: '', risk: false },
          { id: newId(), label: '', risk: false },
        ],
      };
    case 'checkbox':
      return { ...base, type, required: true };
    case 'link':
      return { ...base, type };
  }
}

export function newOption() {
  return { id: newId(), label: '', risk: false };
}

/** Um aviso do editor de formulário: onde está (para o leitor achar) e o que fazer. */
export interface FormIssue {
  /** `null` nos campos fixos; senão, o id do campo extra. */
  fieldId: string | null;
  text: string;
}

/**
 * O que impede salvar o formulário, em português e na ordem da tela. Usa o mesmo esquema da API
 * (`formDefinitionSchema`) e traduz cada recusa para o campo de onde ela vem.
 */
export function formIssues(definition: FormDefinition): FormIssue[] {
  const issues: FormIssue[] = [];
  const position = (index: number) => `Campo ${index + 1}`;
  definition.fields.forEach((field, index) => {
    const where = field.label.trim() ? `“${field.label.trim()}”` : position(index);
    if (field.label.trim() === '') {
      issues.push({ fieldId: field.id, text: `${position(index)}: escreva o rótulo.` });
    }
    if (field.type === 'select') {
      const filled = field.options.filter((option) => option.label.trim() !== '');
      if (filled.length < field.options.length) {
        issues.push({ fieldId: field.id, text: `${where}: preencha todas as opções.` });
      }
      if (field.options.length < SELECT_OPTIONS_MIN) {
        issues.push({
          fieldId: field.id,
          text: `${where}: uma lista precisa de ao menos ${SELECT_OPTIONS_MIN} opções.`,
        });
      }
      const keys = filled.map((option) => catalogNameKey(option.label));
      if (new Set(keys).size !== keys.length) {
        issues.push({ fieldId: field.id, text: `${where}: há opções repetidas.` });
      }
    }
    if (field.type === 'number') {
      if (field.min !== undefined && field.max !== undefined && field.min > field.max) {
        issues.push({ fieldId: field.id, text: `${where}: o mínimo passa do máximo.` });
      }
    }
  });
  // Rede de segurança: qualquer outra recusa do esquema vira um aviso geral.
  if (issues.length === 0 && !formDefinitionSchema.safeParse(definition).success) {
    issues.push({ fieldId: null, text: 'Revise as fotos e os campos: algo não fecha.' });
  }
  return issues;
}

// ── Problemas da atividade ──

/** Linha da lista de problemas no editor: do catálogo, ou criada agora (ainda sem id). */
export type ProblemRow =
  | { kind: 'existing'; id: string; name: string; risk: boolean }
  | { kind: 'new'; key: string; name: string; risk: boolean };

export const problemRowKey = (row: ProblemRow) => (row.kind === 'existing' ? row.id : row.key);

/**
 * O corpo da lista: os do catálogo em `problemIds` e os novos em `newProblems`. A API põe os
 * novos no fim; `reorderAfterSave` diz se a ordem pedida precisa de um segundo envio.
 */
export function problemsBody(rows: readonly ProblemRow[]) {
  return {
    problemIds: rows.flatMap((row) => (row.kind === 'existing' ? [row.id] : [])),
    newProblems: rows.flatMap((row) =>
      row.kind === 'new' ? [{ name: row.name.trim(), risk: row.risk }] : [],
    ),
  };
}

/** Algum problema novo fica antes de um do catálogo: a ordem só sai certa num segundo envio. */
export function needsReorder(rows: readonly ProblemRow[]): boolean {
  const firstNew = rows.findIndex((row) => row.kind === 'new');
  return firstNew !== -1 && rows.slice(firstNew).some((row) => row.kind === 'existing');
}

/**
 * Depois de salvo, os ids na ordem que estava na tela: os novos são achados pelo nome no que a
 * API devolveu. `null` se algum não for achado (aí fica a ordem da API).
 */
export function orderedIdsAfterSave(
  rows: readonly ProblemRow[],
  saved: readonly { id: string; name: string }[],
): string[] | null {
  const byName = new Map(saved.map((problem) => [catalogNameKey(problem.name), problem.id]));
  const ids: string[] = [];
  for (const row of rows) {
    const id = row.kind === 'existing' ? row.id : byName.get(catalogNameKey(row.name));
    if (!id) return null;
    ids.push(id);
  }
  return ids;
}

/** O nome já está na lista da atividade (sem diferenciar maiúsculas e acentos). */
export function rowNameTaken(rows: readonly ProblemRow[], name: string): boolean {
  const key = catalogNameKey(name);
  return rows.some((row) => catalogNameKey(row.name) === key);
}
