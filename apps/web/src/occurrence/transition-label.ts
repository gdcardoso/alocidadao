/**
 * Rótulo curto de um caminho do fluxo para o rodapé da gaveta (A317): "Pendente da concessionária"
 * não cabia ao lado de Recusar e descia para uma linha própria, comendo a gaveta. Só encurta o
 * padrão "Pendente da/do/de …" (o nome inteiro vai no `aria-label` e no diálogo); o resto fica.
 */
export function shortTransitionLabel(label: string): string {
  const match = /^pendente d[aoe]s? (.+)$/i.exec(label.trim());
  if (!match) return label;
  const rest = match[1]!;
  return rest.charAt(0).toUpperCase() + rest.slice(1);
}
