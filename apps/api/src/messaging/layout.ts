/**
 * Layout dos e-mails em HTML (mockup B dos convites): faixa azul, corpo branco sobre fundo cinza,
 * rodapé discreto. Estilos em linha e tabelas, que os clientes de e-mail respeitam.
 */

const BRAND = '#0057b8';
const BUTTON = '#009e60';

export function escapeHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function button(label: string, href: string): string {
  return `<a href="${escapeHtml(href)}" style="display:inline-block;background:${BUTTON};color:#ffffff;padding:11px 20px;border-radius:8px;font-weight:bold;text-decoration:none;margin:4px">${escapeHtml(label)}</a>`;
}

/**
 * Cartão do e-mail. `paragraphs` já vem escapado: o que começa com `<` entra como está, o resto
 * vira parágrafo. `footer` é texto puro.
 */
export function layout({
  headerSuffix,
  paragraphs,
  footer,
}: {
  headerSuffix?: string;
  paragraphs: string[];
  footer: string;
}) {
  const suffix = headerSuffix
    ? ` <span style="font-weight:normal;font-size:13px;opacity:.85">· ${escapeHtml(headerSuffix)}</span>`
    : '';
  const body = paragraphs
    .map((p) => (p.startsWith('<') ? p : `<p style="margin:0 0 14px">${p}</p>`))
    .join('');
  return `<!doctype html>
<html lang="pt-BR"><body style="margin:0;padding:0;background:#f1f5f9">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f1f5f9;padding:20px 0">
<tr><td align="center">
<table role="presentation" width="560" cellpadding="0" cellspacing="0" style="max-width:560px;width:100%;background:#ffffff;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;font-family:Arial,sans-serif;font-size:14px;line-height:1.55;color:#0f172a">
<tr><td style="background:${BRAND};color:#ffffff;padding:16px 20px;font-weight:bold;font-size:17px">Alô Cidadão${suffix}</td></tr>
<tr><td style="padding:20px">${body}<p style="margin:0;color:#64748b;font-size:12px">${escapeHtml(footer)}</p></td></tr>
</table>
</td></tr>
</table>
</body></html>`;
}
