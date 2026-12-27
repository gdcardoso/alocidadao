import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase, schema } from '@alocidadao/db';
import {
  TERMS_VERSION,
  maskEmail,
  type ChallengeResponse,
  type DeviceInfo,
  type EmailLinkResponse,
  type PhoneVerifyResponse,
  type SessionResponse,
} from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { buildApp, type AppOptions } from '../app.js';
import type { EmailSender } from '../messaging/email.js';
import type { PhoneCodeSender } from '../messaging/phone-code.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import { verifyAccessToken } from './tokens.js';
import { nextIbgeCode } from '../test/ibge.js';

const { users, devices, memberships, tenants, sessions, verificationCodes } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const secret = 'segredo-de-teste-da-api-com-mais-de-32-caracteres';

const codesSent: { phone: string; code: string }[] = [];
const emailsSent: { to: string; subject: string; text: string }[] = [];
const phoneCode: PhoneCodeSender = {
  send: async (phone, code) => {
    codesSent.push({ phone, code });
  },
};
const email: EmailSender = {
  send: async (msg) => {
    emailsSent.push(msg);
  },
};

async function build(rateLimit = { max: 1000, timeWindowMs: 60_000 }) {
  const options: AppOptions = {
    database: appDb.db,
    auth: { secret, devFixedCode: '123456', phoneCode, email, rateLimit },
  };
  return buildApp(options);
}

let app: Awaited<ReturnType<typeof build>>;

const daysAgo = (days: number) => new Date(Date.now() - days * 24 * 60 * 60 * 1000);

/** Telefone exclusivo do teste, para não esbarrar no limite de envio de outro caso. */
const newPhone = () => `+55219${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;

const newDevice = (): DeviceInfo => ({
  installationId: randomUUID(),
  platform: 'android',
  appVersion: '1.0.0',
});

async function createUser(values: Partial<typeof users.$inferInsert> & { phone: string }) {
  const [user] = await owner.db
    .insert(users)
    .values({ name: 'Conta de teste', ...values })
    .returning();
  return user!.id;
}

async function startPhone(phone: string) {
  const res = await app.inject({ method: 'POST', url: '/auth/phone/start', payload: { phone } });
  expect(res.statusCode).toBe(200);
  return res.json<ChallengeResponse>();
}

async function verifyPhone(challengeId: string, device: DeviceInfo, code = '123456') {
  return app.inject({
    method: 'POST',
    url: '/auth/phone/verify',
    payload: { challengeId, code, device },
  });
}

async function signInByPhone(phone: string, device: DeviceInfo) {
  const { challengeId } = await startPhone(phone);
  const res = await verifyPhone(challengeId, device);
  expect(res.statusCode).toBe(200);
  return res.json<PhoneVerifyResponse>();
}

async function signup(signupToken: string, name = 'Maria Nova', mail?: string) {
  return app.inject({
    method: 'POST',
    url: '/auth/signup',
    payload: { signupToken, name, email: mail, acceptedTermsVersion: TERMS_VERSION },
  });
}

async function userIdOf(accessToken: string) {
  return (await verifyAccessToken(secret, accessToken))!.userId;
}

async function accountStatusOf(userId: string) {
  const [user] = await owner.db
    .select({ status: users.accountStatus })
    .from(users)
    .where(eq(users.id, userId));
  return user!.status;
}

/** Conta só do painel: CPF e e-mail, sem celular. */
const newCpf = () => `32${String(randomInt(0, 1_000_000_000)).padStart(9, '0')}`;
const panelEmail = () => `painel-${randomUUID()}@exemplo.com`;

async function createPanelUser(values: Partial<typeof users.$inferInsert> = {}) {
  const address = values.email ?? panelEmail();
  const [user] = await owner.db
    .insert(users)
    .values({ name: 'Gestora do Painel', cpf: newCpf(), email: address, ...values })
    .returning();
  return { id: user!.id, email: address };
}

async function linkVerify(challengeId: string, signupToken: string, code = '123456') {
  return app.inject({
    method: 'POST',
    url: '/auth/link/verify',
    payload: { challengeId, code, signupToken, acceptedTermsVersion: TERMS_VERSION },
  });
}

async function newSignupToken(phone = newPhone()) {
  const verified = await signInByPhone(phone, newDevice());
  if (verified.status !== 'needs_profile') throw new Error(`status ${verified.status}`);
  return verified.signupToken;
}

beforeAll(async () => {
  app = await build();
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

describe('app auth routes', () => {
  it('phone start answers the same for known and unknown numbers', async () => {
    const known = newPhone();
    await createUser({ phone: known });
    const unknown = newPhone();

    const a = await startPhone(known);
    const b = await startPhone(unknown);
    expect(Object.keys(a).toSorted()).toEqual(Object.keys(b).toSorted());
    expect(a.expiresInSeconds).toBe(b.expiresInSeconds);
    expect(a.resendInSeconds).toBe(b.resendInSeconds);
    expect(a.challengeId).not.toBe(b.challengeId);

    // O código sai nos dois casos.
    expect(codesSent).toContainEqual({ phone: known, code: '123456' });
    expect(codesSent.some((m) => m.phone === unknown)).toBe(true);
  });

  it('provider failure answers 503 phone_code_not_sent and allows retry right away', async () => {
    let calls = 0;
    const flaky: PhoneCodeSender = {
      send: async () => {
        calls += 1;
        if (calls === 1) throw new Error('provedor fora do ar');
      },
    };
    const flakyApp = await buildApp({
      database: appDb.db,
      auth: { secret, devFixedCode: '123456', phoneCode: flaky, email },
    });
    try {
      const phone = newPhone();
      const start = () =>
        flakyApp.inject({ method: 'POST', url: '/auth/phone/start', payload: { phone } });
      const first = await start();
      expect(first.statusCode).toBe(503);
      expect(first.json()).toMatchObject({ code: 'phone_code_not_sent' });
      // O código descartado não segura os 60 s de espera.
      expect((await start()).statusCode).toBe(200);
    } finally {
      await flakyApp.close();
    }
  });

  it('production without provider answers 503 phone_code_not_configured', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    try {
      const prodApp = await buildApp({
        database: appDb.db,
        auth: { secret, email },
      });
      try {
        const res = await prodApp.inject({
          method: 'POST',
          url: '/auth/phone/start',
          payload: { phone: newPhone() },
        });
        expect(res.statusCode).toBe(503);
        expect(res.json()).toMatchObject({ code: 'phone_code_not_configured' });
      } finally {
        await prodApp.close();
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('phone start refuses a number outside E.164', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/auth/phone/start',
      payload: { phone: '11999998888' },
    });
    expect(res.statusCode).toBe(400);
  });

  it('phone start refuses non-Brazilian numbers and landlines', async () => {
    for (const phone of ['+14155550123', '+551133334444']) {
      const res = await app.inject({
        method: 'POST',
        url: '/auth/phone/start',
        payload: { phone },
      });
      expect(res.statusCode).toBe(400);
    }
  });

  it('phone start rate limit', async () => {
    const phone = newPhone();
    await startPhone(phone);
    const res = await app.inject({
      method: 'POST',
      url: '/auth/phone/start',
      payload: { phone },
    });
    expect(res.statusCode).toBe(429);
    const body = res.json<{ code: string; retryAfterSeconds: number }>();
    expect(body.code).toBe('code_rate_limited');
    expect(body.retryAfterSeconds).toBeGreaterThan(0);
  });

  it('accepts the app fixed code on the phone sign in', async () => {
    const fixedApp = await buildApp({
      database: appDb.db,
      auth: { secret, appFixedCode: '246810', phoneCode, email },
    });
    try {
      const start = await fixedApp.inject({
        method: 'POST',
        url: '/auth/phone/start',
        payload: { phone: newPhone() },
      });
      expect(start.statusCode).toBe(200);
      const res = await fixedApp.inject({
        method: 'POST',
        url: '/auth/phone/verify',
        payload: {
          challengeId: start.json<ChallengeResponse>().challengeId,
          code: '246810',
          device: newDevice(),
        },
      });
      expect(res.statusCode).toBe(200);
    } finally {
      await fixedApp.close();
    }
  });

  it('new number goes to profile then signs in', async () => {
    const phone = newPhone();
    const device = newDevice();
    const verified = await signInByPhone(phone, device);
    expect(verified.status).toBe('needs_profile');
    if (verified.status !== 'needs_profile') return;

    const res = await signup(verified.signupToken, 'Maria Nova', 'maria.nova@exemplo.com');
    expect(res.statusCode).toBe(201);
    const { session } = res.json<SessionResponse>();

    const me = await app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${session.accessToken}` },
    });
    expect(me.statusCode).toBe(200);
    expect(me.json()).toMatchObject({ name: 'Maria Nova', phone });

    const userId = await userIdOf(session.accessToken);
    const [user] = await owner.db.select().from(users).where(eq(users.id, userId));
    expect(user).toMatchObject({
      phone,
      email: 'maria.nova@exemplo.com',
      termsVersion: TERMS_VERSION,
      accountStatus: 'active',
    });
    expect(user!.termsAcceptedAt).not.toBeNull();
    expect(user!.lastActiveAt).not.toBeNull();

    const saved = await owner.db.select().from(devices).where(eq(devices.userId, userId));
    expect(saved).toEqual([
      expect.objectContaining({
        installationId: device.installationId,
        platform: 'android',
        appVersion: '1.0.0',
      }),
    ]);

    // Sem token, ou com o token de cadastro, a rota autenticada recusa.
    const anonymous = await app.inject({ method: 'GET', url: '/me' });
    expect(anonymous.statusCode).toBe(401);
    expect(anonymous.json()).toEqual({ code: 'unauthorized' });
    const withSignupToken = await app.inject({
      method: 'GET',
      url: '/me',
      headers: { authorization: `Bearer ${verified.signupToken}` },
    });
    expect(withSignupToken.statusCode).toBe(401);
  });

  it('existing active account signs in', async () => {
    const phone = newPhone();
    const userId = await createUser({ phone });
    const verified = await signInByPhone(phone, newDevice());
    expect(verified.status).toBe('signed_in');
    if (verified.status !== 'signed_in') return;
    expect(await userIdOf(verified.session.accessToken)).toBe(userId);
    expect(verified.session.accessExpiresInSeconds).toBe(900);
  });

  it('sign in stores device details on the device and the session', async () => {
    const phone = newPhone();
    const userId = await createUser({ phone });
    const device = { ...newDevice(), osVersion: '16', manufacturer: 'samsung', model: 'SM-S908E' };
    const verified = await signInByPhone(phone, device);
    if (verified.status !== 'signed_in') throw new Error(verified.status);

    const [saved] = await owner.db.select().from(devices).where(eq(devices.userId, userId));
    expect(saved).toMatchObject({ osVersion: '16', manufacturer: 'samsung', model: 'SM-S908E' });
    const { sessionId } = (await verifyAccessToken(secret, verified.session.accessToken))!;
    const [session] = await owner.db.select().from(sessions).where(eq(sessions.id, sessionId));
    expect(session!.device).toEqual({
      kind: 'app',
      platform: 'android',
      appVersion: '1.0.0',
      osVersion: '16',
      manufacturer: 'samsung',
      model: 'SM-S908E',
    });
  });

  it('sign in from an old app without device details still works', async () => {
    const phone = newPhone();
    const userId = await createUser({ phone });
    const verified = await signInByPhone(phone, newDevice());
    if (verified.status !== 'signed_in') throw new Error(verified.status);

    const [saved] = await owner.db.select().from(devices).where(eq(devices.userId, userId));
    expect(saved!.model).toBeNull();
    const { sessionId } = (await verifyAccessToken(secret, verified.session.accessToken))!;
    const [session] = await owner.db.select().from(sessions).where(eq(sessions.id, sessionId));
    expect(session!.device).toEqual({ kind: 'app', platform: 'android', appVersion: '1.0.0' });
  });

  it('stale account on unknown device never signs in', async () => {
    const phone = newPhone();
    const oldId = await createUser({
      phone,
      email: 'Antiga.Conta@Exemplo.com',
      lastActiveAt: daysAgo(100),
    });
    const verified = await signInByPhone(phone, newDevice());
    expect(verified.status).toBe('email_check');
    expect(verified).not.toHaveProperty('session');
    if (verified.status !== 'email_check') return;
    expect(verified.maskedEmail).toBe(maskEmail('Antiga.Conta@Exemplo.com'));

    // O código foi para o e-mail da conta antiga, em minúsculas.
    expect(emailsSent).toContainEqual({
      to: 'antiga.conta@exemplo.com',
      subject: 'Seu código do Alô Cidadão',
      text: 'Seu código é 123456. Ele vale por 10 minutos. Se você não pediu este código, ignore este e-mail.',
    });

    // O código do e-mail não serve no lugar do código do celular.
    const wrongRoute = await verifyPhone(verified.recoveryChallengeId, newDevice());
    expect(wrongRoute.statusCode).toBe(400);
    expect(wrongRoute.json()).toEqual({ code: 'code_invalid' });

    // Nenhuma sessão foi criada para a conta antiga, que continua ativa.
    const oldSessions = await owner.db.select().from(sessions).where(eq(sessions.userId, oldId));
    expect(oldSessions).toEqual([]);
    expect(await accountStatusOf(oldId)).toBe('active');
  });

  it('stale account recovers by e-mail or freezes on signup', async () => {
    const phone = newPhone();
    const oldId = await createUser({
      phone,
      email: 'parada@exemplo.com',
      lastActiveAt: daysAgo(100),
    });
    const verified = await signInByPhone(phone, newDevice());
    if (verified.status !== 'email_check') throw new Error(`status ${verified.status}`);

    const recovered = await app.inject({
      method: 'POST',
      url: '/auth/recovery/verify',
      payload: {
        challengeId: verified.recoveryChallengeId,
        code: '123456',
        signupToken: verified.signupToken,
      },
    });
    expect(recovered.statusCode).toBe(200);
    const oldSession = recovered.json<SessionResponse>().session;
    expect(await userIdOf(oldSession.accessToken)).toBe(oldId);

    // A pessoa poderia, em vez disso, criar conta nova com o mesmo token de cadastro.
    // Volta a conta para "parada" para simular essa escolha.
    await owner.db
      .update(users)
      .set({ lastActiveAt: daysAgo(100) })
      .where(eq(users.id, oldId));
    const created = await signup(verified.signupToken, 'Dono Novo');
    expect(created.statusCode).toBe(201);
    const newId = await userIdOf(created.json<SessionResponse>().session.accessToken);
    expect(newId).not.toBe(oldId);
    expect(await accountStatusOf(oldId)).toBe('frozen');

    // As sessões da conta congelada deixam de renovar.
    const refresh = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken: oldSession.refreshToken },
    });
    expect(refresh.statusCode).toBe(401);

    // De novo com o mesmo token: o telefone já é da conta nova.
    const again = await signup(verified.signupToken, 'Outra Pessoa');
    expect(again.statusCode).toBe(409);
    expect(again.json()).toEqual({ code: 'phone_in_use' });
  });

  it('stale account goes to profile when the recovery e-mail is rate limited', async () => {
    const phone = newPhone();
    const mail = `limite.${randomInt(0, 1_000_000)}@exemplo.com`;
    const oldId = await createUser({ phone, email: mail, lastActiveAt: daysAgo(100) });
    // Um código de recuperação acabou de ir para esse e-mail: o próximo esbarra nos 60 s.
    await owner.db.insert(verificationCodes).values({
      id: randomUUID(),
      purpose: 'account_recovery',
      target: mail,
      userId: oldId,
      codeHash: 'anterior',
      expiresAt: sql`now() + interval '10 minutes'`,
    });

    // O código do celular já foi gasto: a pessoa segue para o cadastro, sem 429.
    const verified = await signInByPhone(phone, newDevice());
    expect(verified.status).toBe('needs_profile');
    if (verified.status !== 'needs_profile') return;
    expect(emailsSent.some((m) => m.to === mail)).toBe(false);

    const created = await signup(verified.signupToken, 'Pessoa Nova');
    expect(created.statusCode).toBe(201);
    expect(await accountStatusOf(oldId)).toBe('frozen');
  });

  it('signup stores the e-mail in lower case', async () => {
    const verified = await signInByPhone(newPhone(), newDevice());
    if (verified.status !== 'needs_profile') throw new Error(`status ${verified.status}`);
    const res = await signup(verified.signupToken, 'Caixa Alta', 'Caixa.Alta@Exemplo.COM');
    expect(res.statusCode).toBe(201);
    const userId = await userIdOf(res.json<SessionResponse>().session.accessToken);
    const [user] = await owner.db.select().from(users).where(eq(users.id, userId));
    expect(user!.email).toBe('caixa.alta@exemplo.com');
  });

  it('recovery code only works for the account in the signup token', async () => {
    const phoneA = newPhone();
    const phoneB = newPhone();
    await createUser({ phone: phoneA, email: 'a.parada@exemplo.com', lastActiveAt: daysAgo(100) });
    await createUser({ phone: phoneB, email: 'b.parada@exemplo.com', lastActiveAt: daysAgo(100) });
    const a = await signInByPhone(phoneA, newDevice());
    const b = await signInByPhone(phoneB, newDevice());
    if (a.status !== 'email_check' || b.status !== 'email_check') throw new Error('status');

    const res = await app.inject({
      method: 'POST',
      url: '/auth/recovery/verify',
      payload: { challengeId: a.recoveryChallengeId, code: '123456', signupToken: b.signupToken },
    });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'code_invalid' });

    const badToken = await app.inject({
      method: 'POST',
      url: '/auth/recovery/verify',
      payload: { challengeId: b.recoveryChallengeId, code: '123456', signupToken: 'nao-e-token' },
    });
    expect(badToken.statusCode).toBe(401);
    expect(badToken.json()).toEqual({ code: 'signup_token_invalid' });
  });

  it('stale account without email goes straight to profile and freezes on signup', async () => {
    const phone = newPhone();
    const oldId = await createUser({ phone, lastActiveAt: daysAgo(100) });
    const verified = await signInByPhone(phone, newDevice());
    expect(verified.status).toBe('needs_profile');
    if (verified.status !== 'needs_profile') return;
    expect(await accountStatusOf(oldId)).toBe('active');

    const created = await signup(verified.signupToken, 'Pessoa Nova');
    expect(created.statusCode).toBe(201);
    const newId = await userIdOf(created.json<SessionResponse>().session.accessToken);
    expect(newId).not.toBe(oldId);
    expect(await accountStatusOf(oldId)).toBe('frozen');
  });

  it('signup is refused when the old account is no longer stale', async () => {
    const phone = newPhone();
    const oldId = await createUser({ phone, lastActiveAt: daysAgo(100) });
    const verified = await signInByPhone(phone, newDevice());
    if (verified.status !== 'needs_profile') throw new Error(`status ${verified.status}`);

    // A dona da conta voltou a usar o app antes do cadastro.
    await owner.db.update(users).set({ lastActiveAt: new Date() }).where(eq(users.id, oldId));
    const res = await signup(verified.signupToken);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'phone_in_use' });
    expect(await accountStatusOf(oldId)).toBe('active');

    const invalid = await signup('token-qualquer');
    expect(invalid.statusCode).toBe(401);
    expect(invalid.json()).toEqual({ code: 'signup_token_invalid' });
  });

  it('stale account on known device signs in', async () => {
    const phone = newPhone();
    const device = newDevice();
    const oldId = await createUser({
      phone,
      email: 'conhecido@exemplo.com',
      lastActiveAt: daysAgo(100),
    });
    await owner.db.insert(devices).values({
      userId: oldId,
      installationId: device.installationId,
      platform: 'android',
      appVersion: '0.9.0',
    });

    const verified = await signInByPhone(phone, device);
    expect(verified.status).toBe('signed_in');
    if (verified.status !== 'signed_in') return;
    expect(await userIdOf(verified.session.accessToken)).toBe(oldId);
  });

  it('locked code rejects the right code', async () => {
    const { challengeId } = await startPhone(newPhone());
    const device = newDevice();
    for (let attempt = 1; attempt <= 5; attempt++) {
      const res = await verifyPhone(challengeId, device, '000000');
      expect(res.statusCode).toBe(400);
      expect(res.json()).toEqual({ code: attempt < 5 ? 'code_invalid' : 'code_locked' });
    }
    const right = await verifyPhone(challengeId, device, '123456');
    expect(right.statusCode).toBe(400);
    expect(right.json()).toEqual({ code: 'code_locked' });
  });

  it('invited agent becomes active on first sign in', async () => {
    const phone = newPhone();
    const agentId = await createUser({ phone, name: 'Agente Convidado' });
    const [tenant] = await owner.db
      .insert(tenants)
      .values({
        name: 'Município Convite',
        displayName: 'Prefeitura Convite',
        city: 'Convite',
        state: 'SP',
        ibgeCode: await nextIbgeCode(owner.db),
        status: 'active',
      })
      .returning();
    await owner.db
      .insert(memberships)
      .values({ tenantId: tenant!.id, userId: agentId, role: 'field_agent', status: 'invited' });

    const verified = await signInByPhone(phone, newDevice());
    expect(verified.status).toBe('signed_in');

    const [membership] = await owner.db
      .select({ status: memberships.status })
      .from(memberships)
      .where(and(eq(memberships.userId, agentId), eq(memberships.tenantId, tenant!.id)));
    expect(membership!.status).toBe('active');
  });

  it('refresh fails after logout', async () => {
    const phone = newPhone();
    await createUser({ phone });
    const verified = await signInByPhone(phone, newDevice());
    if (verified.status !== 'signed_in') throw new Error(`status ${verified.status}`);
    const { accessToken, refreshToken } = verified.session;

    const refreshed = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken },
    });
    expect(refreshed.statusCode).toBe(200);
    const body = refreshed.json<{ accessToken: string; accessExpiresInSeconds: number }>();
    expect(body.accessExpiresInSeconds).toBe(900);
    expect(await verifyAccessToken(secret, body.accessToken)).toEqual(
      await verifyAccessToken(secret, accessToken),
    );

    const anonymous = await app.inject({ method: 'POST', url: '/auth/logout' });
    expect(anonymous.statusCode).toBe(401);

    const logout = await app.inject({
      method: 'POST',
      url: '/auth/logout',
      headers: { authorization: `Bearer ${accessToken}` },
    });
    expect(logout.statusCode).toBe(204);

    const sessionId = (await verifyAccessToken(secret, accessToken))!.sessionId;
    const [session] = await owner.db
      .select({ revokedAt: sessions.revokedAt })
      .from(sessions)
      .where(eq(sessions.id, sessionId));
    expect(session!.revokedAt).not.toBeNull();

    const after = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken },
    });
    expect(after.statusCode).toBe(401);
    expect(after.json()).toEqual({ code: 'session_expired' });
  });

  it('logout clears the push token of the session device', async () => {
    const phone = newPhone();
    const userId = await createUser({ phone });
    const device = newDevice();
    const other = newDevice();
    const verified = await signInByPhone(phone, device);
    if (verified.status !== 'signed_in') throw new Error(`status ${verified.status}`);
    const { accessToken } = verified.session;
    const headers = { authorization: `Bearer ${accessToken}` };
    for (const [d, pushToken] of [
      [device, `push-${randomUUID()}`],
      [other, `push-${randomUUID()}`],
    ] as const) {
      const res = await app.inject({
        method: 'PUT',
        url: `/me/devices/${d.installationId}`,
        headers,
        payload: { platform: d.platform, appVersion: d.appVersion, pushToken },
      });
      expect(res.statusCode).toBe(204);
    }

    const logout = await app.inject({ method: 'POST', url: '/auth/logout', headers });
    expect(logout.statusCode).toBe(204);

    const saved = await owner.db
      .select({ installationId: devices.installationId, pushToken: devices.pushToken })
      .from(devices)
      .where(eq(devices.userId, userId));
    expect(saved.find((d) => d.installationId === device.installationId)?.pushToken).toBeNull();
    // O outro aparelho da conta continua recebendo.
    expect(saved.find((d) => d.installationId === other.installationId)?.pushToken).not.toBeNull();
  });

  it('revoking a session on the server clears the device push token', async () => {
    const phone = newPhone();
    const userId = await createUser({ phone });
    const device = newDevice();
    const other = newDevice();
    const verified = await signInByPhone(phone, device);
    if (verified.status !== 'signed_in') throw new Error(`status ${verified.status}`);
    const { accessToken, refreshToken } = verified.session;
    const headers = { authorization: `Bearer ${accessToken}` };
    for (const [d, pushToken] of [
      [device, `push-${randomUUID()}`],
      [other, `push-${randomUUID()}`],
    ] as const) {
      const res = await app.inject({
        method: 'PUT',
        url: `/me/devices/${d.installationId}`,
        headers,
        payload: { platform: d.platform, appVersion: d.appVersion, pushToken },
      });
      expect(res.statusCode).toBe(204);
    }

    // Sessão ainda válida: renovar não mexe no token.
    const alive = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken },
    });
    expect(alive.statusCode).toBe(200);
    const tokenOf = async (installationId: string) =>
      (
        await owner.db
          .select({ pushToken: devices.pushToken })
          .from(devices)
          .where(and(eq(devices.userId, userId), eq(devices.installationId, installationId)))
      )[0]?.pushToken;
    expect(await tokenOf(device.installationId)).not.toBeNull();

    // O servidor revoga a sessão (por exemplo, outra conta ganhou o número): a renovação falha.
    await owner.db
      .update(sessions)
      .set({ revokedAt: new Date() })
      .where(eq(sessions.userId, userId));
    const refused = await app.inject({
      method: 'POST',
      url: '/auth/refresh',
      payload: { refreshToken },
    });
    expect(refused.statusCode).toBe(401);

    expect(await tokenOf(device.installationId)).toBeNull();
    // O outro aparelho da conta não é tocado.
    expect(await tokenOf(other.installationId)).not.toBeNull();
  });

  it('auth rate limit per IP', async () => {
    const limited = await build({ max: 3, timeWindowMs: 60_000 });
    try {
      for (let i = 0; i < 3; i++) {
        const res = await limited.inject({
          method: 'POST',
          url: '/auth/refresh',
          payload: { refreshToken: 'desconhecido' },
        });
        expect(res.statusCode).toBe(401);
      }
      const fourth = await limited.inject({
        method: 'POST',
        url: '/auth/refresh',
        payload: { refreshToken: 'desconhecido' },
      });
      expect(fourth.statusCode).toBe(429);
      expect(fourth.json()).toMatchObject({ code: 'rate_limited' });

      // O limite vale só para /auth.
      const health = await limited.inject({ method: 'GET', url: '/health' });
      expect(health.statusCode).toBe(200);
    } finally {
      await limited.close();
    }
  });
});

describe('ligar o celular à conta do painel', () => {
  it('signup with the e-mail of a panel account without phone sends a link code', async () => {
    const panel = await createPanelUser({ platformRole: 'admin' });
    const phone = newPhone();
    const signupToken = await newSignupToken(phone);

    const res = await signup(signupToken, 'Nome do App', panel.email.toUpperCase());
    expect(res.statusCode).toBe(202);
    const body = res.json<EmailLinkResponse>();
    expect(body).toMatchObject({ status: 'email_link', maskedEmail: maskEmail(panel.email) });
    expect(emailsSent.at(-1)?.to).toBe(panel.email);
    // Nada foi criado com o celular.
    expect(await owner.db.select().from(users).where(eq(users.phone, phone))).toEqual([]);

    const linked = await linkVerify(body.challengeId, signupToken);
    expect(linked.statusCode).toBe(200);
    const { session } = linked.json<SessionResponse>();
    expect(await userIdOf(session.accessToken)).toBe(panel.id);

    const [user] = await owner.db.select().from(users).where(eq(users.id, panel.id));
    expect(user).toMatchObject({ name: 'Gestora do Painel', phone, termsVersion: TERMS_VERSION });
    expect(user!.termsAcceptedAt).not.toBeNull();

    // Daqui em diante, o celular entra direto na mesma conta. Recua o código anterior para
    // não esbarrar na espera de 60 s entre envios ao mesmo número.
    await owner.db
      .update(verificationCodes)
      .set({ createdAt: daysAgo(1) })
      .where(eq(verificationCodes.target, phone));
    const again = await signInByPhone(phone, newDevice());
    expect(again.status).toBe('signed_in');
    if (again.status !== 'signed_in') return;
    expect(await userIdOf(again.session.accessToken)).toBe(panel.id);

    // A sessão do app não abre o painel nem o backoffice.
    const headers = { authorization: `Bearer ${session.accessToken}` };
    const panelRes = await app.inject({ method: 'GET', url: '/panel/context', headers });
    expect(panelRes.statusCode).toBe(401);
    const backoffice = await app.inject({ method: 'GET', url: '/backoffice/context', headers });
    expect(backoffice.statusCode).toBe(403);
    expect(backoffice.json()).toEqual({ code: 'not_platform_staff' });
  });

  it('signup with the e-mail of an account that has a phone stays email_in_use', async () => {
    const owned = panelEmail();
    await createUser({ phone: newPhone(), email: owned });
    const res = await signup(await newSignupToken(), 'Maria', owned);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'email_in_use' });
  });

  it('link verify refuses a code of another purpose', async () => {
    const signupToken = await newSignupToken();
    const { challengeId } = await startPhone(newPhone());
    const res = await linkVerify(challengeId, signupToken);
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ code: 'code_invalid' });
  });

  it('link verify refuses an invalid signup token', async () => {
    const panel = await createPanelUser();
    const signupToken = await newSignupToken();
    const sent = await signup(signupToken, 'Maria', panel.email);
    const res = await linkVerify(sent.json<EmailLinkResponse>().challengeId, 'token-qualquer');
    expect(res.statusCode).toBe(401);
    expect(res.json()).toEqual({ code: 'signup_token_invalid' });
  });

  it('account that got a phone after the code was sent is not linked', async () => {
    const panel = await createPanelUser();
    const signupToken = await newSignupToken();
    const sent = await signup(signupToken, 'Maria', panel.email);
    const otherPhone = newPhone();
    await owner.db.update(users).set({ phone: otherPhone }).where(eq(users.id, panel.id));

    const res = await linkVerify(sent.json<EmailLinkResponse>().challengeId, signupToken);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'link_not_allowed' });
    const [user] = await owner.db.select().from(users).where(eq(users.id, panel.id));
    expect(user!.phone).toBe(otherPhone);
  });

  it('phone of another active account answers phone_in_use', async () => {
    const panel = await createPanelUser();
    const phone = newPhone();
    const signupToken = await newSignupToken(phone);
    const sent = await signup(signupToken, 'Maria', panel.email);
    // Outra conta ganhou o número entre o envio e a confirmação.
    await createUser({ phone });

    const res = await linkVerify(sent.json<EmailLinkResponse>().challengeId, signupToken);
    expect(res.statusCode).toBe(409);
    expect(res.json()).toEqual({ code: 'phone_in_use' });
  });

  it('stale account on the same number is frozen when linking', async () => {
    const phone = newPhone();
    const staleId = await createUser({ phone, lastActiveAt: daysAgo(100) });
    const signupToken = await newSignupToken(phone);
    const panel = await createPanelUser();

    const sent = await signup(signupToken, 'Maria', panel.email);
    expect(sent.statusCode).toBe(202);
    const res = await linkVerify(sent.json<EmailLinkResponse>().challengeId, signupToken);
    expect(res.statusCode).toBe(200);
    expect(await accountStatusOf(staleId)).toBe('frozen');
    expect(await userIdOf(res.json<SessionResponse>().session.accessToken)).toBe(panel.id);
  });
});
