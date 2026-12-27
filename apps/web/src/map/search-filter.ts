/** Sem acento e em minúsculas, para a busca do filtro (A291). */
export function normalizeSearch(text: string): string {
  return text
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .trim();
}

/**
 * Opções cujo nome tem o trecho buscado, ignorando acento e caixa, em três grupos: o nome que
 * começa pelo trecho ("seto" → "Setor Aeroporto"), depois quem tem uma palavra que começa por ele
 * ("Bairro Goiá Setor Veloso"), depois o trecho no meio de uma palavra ("Altiplanalto"; A328).
 */
export function filterOptions<T extends { label: string }>(
  options: readonly T[],
  query: string,
): T[] {
  const needle = normalizeSearch(query);
  if (!needle) return [...options];
  const nameStart: T[] = [];
  const wordStart: T[] = [];
  const inside: T[] = [];
  for (const option of options) {
    const label = normalizeSearch(option.label);
    const index = label.indexOf(needle);
    if (index < 0) continue;
    if (index === 0) nameStart.push(option);
    else if (label.includes(` ${needle}`)) wordStart.push(option);
    else inside.push(option);
  }
  return [...nameStart, ...wordStart, ...inside];
}
