/** Textos do montador repetidos no painel, no índice, nas confirmações e nos anúncios. */

export const REMOVED_STEP = 'etapa removida';

export function stepTitle(name: string): string {
  return name.trim() || 'Etapa sem nome';
}

export function transitionTitle(label: string): string {
  return label.trim() || 'Transição sem rótulo';
}

/**
 * "Etapa Vistoria", sem repetir a palavra quando o nome já começa por ela: a etapa nova dos
 * editores se chama "Etapa 4", e o anúncio não pode dizer "Etapa Etapa 4 criada".
 */
export function stepPhrase(name: string): string {
  const title = stepTitle(name);
  return /^etapa\b/i.test(title) ? title : `Etapa ${title}`;
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * Nome da linha com as partes separadas por vírgula: o texto visível fica em `span`s sem espaço
 * entre eles, e o leitor de tela juntaria "TriagemAnálise".
 */
export function rowName(parts: readonly string[], hasProblem: boolean): string {
  return [...parts.filter(Boolean), hasProblem ? 'Corrigir' : ''].filter(Boolean).join(', ');
}
