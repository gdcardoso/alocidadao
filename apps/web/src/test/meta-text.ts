/**
 * Matcher de texto para linhas em `CardMeta` (o subtítulo do `TopBar` com " · "): as partes ficam
 * em elementos próprios, então `getByText('a · b')` não acha. Este acha o elemento mais fundo
 * cujo texto corrido é exatamente o dado (ou casa com a expressão).
 */
export function metaText(text: string | RegExp) {
  // Como o `getByText` padrão: espaços (inclusive o não separável de "há 10 dias") viram um só.
  const normalize = (value: string) => value.replace(/\s+/g, ' ').trim();
  const matches = (value: string | null | undefined) =>
    value != null &&
    (typeof text === 'string' ? normalize(value) === text : text.test(normalize(value)));
  return (_content: string, element: Element | null) =>
    element !== null &&
    matches(element.textContent) &&
    !Array.from(element.children).some((child) => matches(child.textContent));
}
