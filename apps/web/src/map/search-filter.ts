/** Sem acento e em minúsculas, para a busca do filtro (A291). */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Opções cujo nome tem o trecho buscado, ignorando acento e caixa. Quem tem o trecho no começo de
 * uma palavra vem antes ("planalto" acha "Setor Planalto" antes de "Altiplanalto").
 */
export function filterOptions<T extends { label: string }>(
  options: readonly T[],
  query: string,
): T[] {
  const needle = normalizeSearch(query);
  if (!needle) return [...options];
  const wordStart: T[] = [];
  const inside: T[] = [];
  for (const option of options) {
    const label = normalizeSearch(option.label);
    const index = label.indexOf(needle);
    if (index < 0) continue;
    if (index === 0 || label[index - 1] === ' ') wordStart.push(option);
    else inside.push(option);
  }
  return [...wordStart, ...inside];
}
