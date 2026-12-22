import { afterEach, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { InviteLinks } from '../messaging/invites.js';
import { testAuthOptions } from '../test/session.js';

let app: Awaited<ReturnType<typeof buildApp>> | undefined;

afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function get(links?: InviteLinks) {
  app = await buildApp(links ? { invites: links } : {});
  return app.inject({ method: 'GET', url: '/public/agent-app' });
}

describe('GET /public/agent-app', () => {
  it('returns the APK link of the invite, without login', async () => {
    const res = await get({
      panelUrl: 'https://homolog.test',
      playStoreUrl: 'https://homolog.test/app/alocidadao-homolog.apk',
      appStoreUrl: null,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({
      androidUrl: 'https://homolog.test/app/alocidadao-homolog.apk',
      androidIsApk: true,
    });
    expect(res.headers['cache-control']).toBe('public, max-age=300');
  });

  it('says when the link is a store page', async () => {
    const res = await get({
      panelUrl: 'https://painel.test',
      playStoreUrl: 'https://play.google.com/store/apps/details?id=br.alocidadao',
      appStoreUrl: null,
    });
    expect(res.json()).toEqual({
      androidUrl: 'https://play.google.com/store/apps/details?id=br.alocidadao',
      androidIsApk: false,
    });
  });

  it('stays public with authentication on', async () => {
    app = await buildApp({
      auth: testAuthOptions,
      invites: {
        panelUrl: 'https://homolog.test',
        playStoreUrl: 'https://homolog.test/app/alocidadao-homolog.apk',
        appStoreUrl: null,
      },
    });
    const res = await app.inject({ method: 'GET', url: '/public/agent-app' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ androidIsApk: true });
  });

  it('without a configured link returns null', async () => {
    const res = await get();
    expect(res.json()).toEqual({ androidUrl: null, androidIsApk: false });
  });
});
