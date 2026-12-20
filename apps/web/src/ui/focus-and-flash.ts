/**
 * Leva o foco a um campo por um atalho (o aviso do rodapé que leva ao que falta) e mostra onde
 * ele pousou: rola até o centro, desenha o anel de foco mesmo depois de um clique (que sozinho
 * não o mostra) e acende um halo breve em `highlight` (o cartão da opção, por exemplo).
 */
export function focusAndFlash(target: HTMLElement, highlight: HTMLElement = target) {
  target.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
  // `focusVisible` ainda não está nos tipos do DOM de todas as versões do TypeScript.
  target.focus({ preventScroll: true, focusVisible: true } as FocusOptions);
  highlight.removeAttribute('data-flash');
  // Força o reinício da animação quando o atalho é usado duas vezes seguidas.
  void highlight.offsetWidth;
  highlight.setAttribute('data-flash', '');
  window.setTimeout(() => highlight.removeAttribute('data-flash'), 1500);
}
