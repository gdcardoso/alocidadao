import { describe, expect, it } from 'vitest';
import {
  agentInviteEmail,
  panelInviteEmail,
  staffInviteEmail,
  type InviteLinks,
} from './invites.js';

const links: InviteLinks = {
  panelUrl: 'http://painel.test',
  playStoreUrl: 'http://play.test/app',
  appStoreUrl: 'http://apple.test/app',
};
const noStores: InviteLinks = { panelUrl: links.panelUrl, playStoreUrl: null, appStoreUrl: null };

const panel = () =>
  panelInviteEmail({
    to: 'maria@exemplo.com',
    name: 'Maria Souza',
    tenantName: 'Prefeitura de Goiânia',
    role: 'manager',
    links,
  });
const agent = (l = links, teamNames = ['Iluminação Pública']) =>
  agentInviteEmail({
    to: 'joao@exemplo.com',
    name: 'João Lima',
    tenantName: 'Prefeitura de Goiânia',
    teamNames,
    phone: '+5562991234321',
    links: l,
  });
const staff = () =>
  staffInviteEmail({ to: 'eq@exemplo.com', name: 'Ana Dias', platformRole: 'support', links });

describe('panelInviteEmail', () => {
  it('builds the management invite', () => {
    const m = panel();
    expect(m.subject).toBe('Você foi convidado para o painel do Alô Cidadão');
    expect(m.fromName).toBe('Alô Cidadão · Prefeitura de Goiânia');
    expect(m.html).toContain('href="http://painel.test/entrar"');
    expect(m.text).toContain('http://painel.test/entrar');
    expect(m.html).toContain('Entrar no painel');
    expect(m.text).toContain('digite o seu CPF');
    expect(m.text).toContain('Não existe senha');
    expect(m.text).toContain('Olá, Maria.');
    expect(m.text).toContain('Gestor');
  });

  it('names the tenant admin profile', () => {
    const m = panelInviteEmail({
      to: 'a@b.com',
      name: 'Rui',
      tenantName: 'Prefeitura de Goiânia',
      role: 'tenant_admin',
      links,
    });
    expect(m.text).toContain('Administrador da prefeitura');
  });
});

describe('agentInviteEmail', () => {
  it('links both stores and shows the masked phone', () => {
    const m = agent();
    expect(m.html).toContain('href="http://play.test/app"');
    expect(m.html).toContain('href="http://apple.test/app"');
    expect(m.html).toContain('Iluminação Pública');
    expect(m.html).toContain('(62) •••••-4321');
    expect(m.text).toContain('código pelo WhatsApp');
    expect(m.text).toContain('Não existe senha');
    expect(m.text).toContain('agente da equipe Iluminação Pública no');
  });

  it('keeps the store buttons and no install note for store links', () => {
    const m = agent();
    expect(m.html).toContain('Baixar no Google Play');
    expect(m.text).not.toContain('fora da loja');
    expect(m.text).not.toContain('só para Android');
  });

  it('names the APK link as the Android app and explains how to install it', () => {
    const apkLinks: InviteLinks = {
      panelUrl: links.panelUrl,
      playStoreUrl: 'https://homolog.test/app/alocidadao-homolog.apk',
      appStoreUrl: null,
    };
    const m = agent(apkLinks);
    expect(m.html).toContain('Baixar o app para Android');
    expect(m.html).toContain('href="https://homolog.test/app/alocidadao-homolog.apk"');
    expect(m.html).not.toContain('Google Play');
    expect(m.text).toContain(
      'Baixar o app para Android: https://homolog.test/app/alocidadao-homolog.apk',
    );
    expect(m.text).toContain('fora da loja');
    expect(m.text).toContain('permita instalar apps vindos do navegador ou do app de e-mail');
    expect(m.text).toContain('Instalar mesmo assim');
    expect(m.text).toContain('Por enquanto o app existe só para Android.');
    expect(m.html).toContain('Por enquanto o app existe só para Android.');
    // O aviso vem antes do passo de entrar.
    expect(m.text.indexOf('fora da loja')).toBeLessThan(m.text.indexOf('Depois de instalar'));
  });

  it('with an APK and an App Store link, does not say Android only', () => {
    const m = agent({ ...links, playStoreUrl: 'https://homolog.test/app/a.apk' });
    expect(m.text).toContain('fora da loja');
    expect(m.text).not.toContain('só para Android');
    expect(m.html).toContain('Baixar na App Store');
  });

  it('names every team of an agent in more than one', () => {
    expect(agent(links, ['Limpeza', 'Poda']).text).toContain(
      'agente das equipes Limpeza e Poda no',
    );
    expect(agent(links, ['A', 'B', 'C']).html).toContain(
      'agente das equipes <b>A</b>, <b>B</b> e <b>C</b> no',
    );
  });

  it('falls back to a store search hint without links', () => {
    const m = agent(noStores);
    expect(m.html).toContain('Procure <b>Alô Cidadão</b> na loja');
    expect(m.html).not.toContain('Baixar');
    expect(m.text).not.toContain('Baixar');
  });
});

describe('entry link', () => {
  it('points the panel and staff buttons to /entrar without a double slash', () => {
    const slash = { ...links, panelUrl: 'http://painel.test/' };
    const panelMail = panelInviteEmail({
      to: 'a@b.com',
      name: 'Ana',
      tenantName: 'Prefeitura',
      role: 'manager',
      links: slash,
    });
    const staffMail = staffInviteEmail({
      to: 'a@b.com',
      name: 'Ana',
      platformRole: 'admin',
      links: slash,
    });
    for (const m of [panelMail, staffMail]) {
      expect(m.html).toContain('href="http://painel.test/entrar"');
      expect(m.text).toContain('http://painel.test/entrar');
    }
  });
});

describe('staffInviteEmail', () => {
  it('builds the staff invite', () => {
    const m = staff();
    expect(m.subject).toBe('Você foi adicionado à equipe do Alô Cidadão');
    expect(m.fromName).toBe('Alô Cidadão');
    expect(m.html).toContain('Entrar no backoffice');
    expect(m.html).toContain('Suporte');
  });
});

describe('invite emails', () => {
  it('escapes the name in the HTML', () => {
    const m = panelInviteEmail({
      to: 'a@b.com',
      name: 'Ana<b>&"x"',
      tenantName: 'Prefeitura <i>&',
      role: 'manager',
      links,
    });
    expect(m.html).toContain('Ana&lt;b&gt;&amp;&quot;x&quot;');
    expect(m.html).toContain('Prefeitura &lt;i&gt;&amp;');
    expect(m.html).not.toContain('<i>');
  });

  it('never offers a password', () => {
    for (const m of [panel(), agent(), staff()]) {
      for (const part of [m.subject, m.text, m.html ?? '']) {
        expect(part).not.toMatch(/senha provisória|crie sua senha|sua senha/i);
      }
    }
  });
});
