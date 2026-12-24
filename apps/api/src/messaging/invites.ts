import { isApkUrl, maskPhone, PLATFORM_ROLE_LABELS, type PlatformRole } from '@alocidadao/shared';
import type { EmailMessage } from './email.js';
import { button, escapeHtml, layout as cardLayout } from './layout.js';

export type InviteLinks = {
  panelUrl: string;
  playStoreUrl: string | null;
  appStoreUrl: string | null;
};

/** Endereço da tela de entrada do painel, sem barra dupla. */
const entryUrl = (links: InviteLinks) => `${links.panelUrl.replace(/\/+$/, '')}/entrar`;

const firstName = (name: string) => name.trim().split(/\s+/)[0] ?? name;

const centered = (inner: string) => `<p style="text-align:center;margin:20px 0">${inner}</p>`;
const FOOTER_TEXT = 'Se você não esperava este convite, ignore este e-mail.';

/** O cartão comum com o rodapé dos convites. */
const layout = (p: { headerSuffix?: string; paragraphs: string[] }) =>
  cardLayout({ ...p, footer: FOOTER_TEXT });
const LOGIN_TEXT =
  'Na tela de entrada, digite o seu CPF. Enviaremos um código para este e-mail. Não existe senha: a cada acesso você recebe um código novo.';

/** Convite de gestão: admin da prefeitura e gestor. */
export function panelInviteEmail(p: {
  to: string;
  name: string;
  tenantName: string;
  role: 'tenant_admin' | 'manager';
  links: InviteLinks;
}): EmailMessage {
  const greeting = `Olá, ${firstName(p.name)}.`;
  const profile = p.role === 'tenant_admin' ? 'Administrador da prefeitura' : 'Gestor';
  const intro = (esc: (s: string) => string, bold: (s: string) => string) =>
    `A ${esc(p.tenantName)} cadastrou você no Alô Cidadão, o sistema que recebe e acompanha as solicitações dos moradores, com o perfil ${bold(esc(profile))}.`;
  const text = [
    greeting,
    intro(
      (s) => s,
      (s) => s,
    ),
    `Entrar no painel: ${entryUrl(p.links)}`,
    LOGIN_TEXT,
    FOOTER_TEXT,
  ].join('\n\n');
  const html = layout({
    headerSuffix: p.tenantName,
    paragraphs: [
      escapeHtml(greeting),
      intro(escapeHtml, (s) => `<b>${s}</b>`),
      centered(button('Entrar no painel', entryUrl(p.links))),
      LOGIN_TEXT,
    ],
  });
  return {
    to: p.to,
    subject: 'Você foi convidado para o painel do Alô Cidadão',
    fromName: `Alô Cidadão · ${p.tenantName}`,
    text,
    html,
  };
}

/** "da equipe X" ou "das equipes X e Y" (nomes já formatados). */
export function teamsPhrase(names: string[]): string {
  if (names.length === 1) return `da equipe ${names[0]}`;
  return `das equipes ${new Intl.ListFormat('pt-BR', { type: 'conjunction' }).format(names)}`;
}

/** Convite do agente: baixar o app e entrar com o celular. */
export function agentInviteEmail(p: {
  to: string;
  name: string;
  tenantName: string;
  teamNames: string[];
  phone: string;
  links: InviteLinks;
}): EmailMessage {
  const greeting = `Olá, ${firstName(p.name)}.`;
  const phone = maskPhone(p.phone);
  const intro = (esc: (s: string) => string, bold: (s: string) => string) =>
    `A ${esc(p.tenantName)} cadastrou você como agente ${teamsPhrase(p.teamNames.map((name) => bold(esc(name))))} no Alô Cidadão. Pelo app, você recebe as solicitações dos moradores e registra o atendimento.`;
  const after = `Depois de instalar, abra o app e digite o seu celular ${phone}. Você recebe um código pelo WhatsApp. Não existe senha. O app já abre na sua lista de atividades.`;

  // Enquanto o app não está nas lojas, o link do Android é o APK: o botão diz o que ele baixa, e o
  // texto avisa da permissão que o Android pede para instalar fora da loja.
  const apk = p.links.playStoreUrl !== null && isApkUrl(p.links.playStoreUrl);
  const stores: { label: string; href: string }[] = [];
  if (p.links.playStoreUrl)
    stores.push({
      label: apk ? 'Baixar o app para Android' : 'Baixar no Google Play',
      href: p.links.playStoreUrl,
    });
  if (p.links.appStoreUrl) stores.push({ label: 'Baixar na App Store', href: p.links.appStoreUrl });
  const apkNote = apk
    ? [
        'O app é instalado direto por este link, fora da loja. Se o Android pedir, toque em Configurações e permita instalar apps vindos do navegador ou do app de e-mail. Se aparecer um aviso de app desconhecido, toque em "Instalar mesmo assim".',
        ...(p.links.appStoreUrl ? [] : ['Por enquanto o app existe só para Android.']),
      ].join(' ')
    : null;

  const text = [
    greeting,
    intro(
      (s) => s,
      (s) => s,
    ),
    stores.length > 0
      ? stores.map((s) => `${s.label}: ${s.href}`).join('\n')
      : 'Procure Alô Cidadão na loja de aplicativos do seu celular.',
    ...(apkNote ? [apkNote] : []),
    after,
    FOOTER_TEXT,
  ].join('\n\n');
  const html = layout({
    headerSuffix: p.tenantName,
    paragraphs: [
      escapeHtml(greeting),
      intro(escapeHtml, (s) => `<b>${s}</b>`),
      stores.length > 0
        ? centered(stores.map((s) => button(s.label, s.href)).join(''))
        : '<p style="margin:0 0 14px">Procure <b>Alô Cidadão</b> na loja de aplicativos do seu celular.</p>',
      ...(apkNote ? [escapeHtml(apkNote)] : []),
      escapeHtml(after),
    ],
  });
  return {
    to: p.to,
    subject: 'Você foi convidado para o app do agente do Alô Cidadão',
    fromName: `Alô Cidadão · ${p.tenantName}`,
    text,
    html,
  };
}

/** Convite da equipe Alô Cidadão (backoffice). */
export function staffInviteEmail(p: {
  to: string;
  name: string;
  platformRole: PlatformRole;
  links: InviteLinks;
}): EmailMessage {
  const greeting = `Olá, ${firstName(p.name)}.`;
  const role = PLATFORM_ROLE_LABELS[p.platformRole];
  const text = [
    greeting,
    `Você foi adicionado à equipe do Alô Cidadão com o papel ${role}.`,
    `Entrar no backoffice: ${entryUrl(p.links)}`,
    LOGIN_TEXT,
    FOOTER_TEXT,
  ].join('\n\n');
  const html = layout({
    paragraphs: [
      escapeHtml(greeting),
      `Você foi adicionado à equipe do Alô Cidadão com o papel <b>${escapeHtml(role)}</b>.`,
      centered(button('Entrar no backoffice', entryUrl(p.links))),
      LOGIN_TEXT,
    ],
  });
  return {
    to: p.to,
    subject: 'Você foi adicionado à equipe do Alô Cidadão',
    fromName: 'Alô Cidadão',
    text,
    html,
  };
}
