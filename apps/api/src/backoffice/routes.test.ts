import { randomInt, randomUUID } from 'node:crypto';
import { createDatabase, schema } from '@alocidadao/db';
import { EMPTY_TRANSITION_REQUIREMENTS, type FormDefinition } from '@alocidadao/shared';
import { eq, sql } from 'drizzle-orm';
import Fastify from 'fastify';
import {
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from 'fastify-type-provider-zod';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import type { EmailMessage } from '../messaging/email.js';
import { staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';
import { registerBackofficeRoutes } from './routes.js';
import { nextIbgeCode } from '../test/ibge.js';

const { users, staffAuditEvents, municipalities, cityInterest } = schema;

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

const emailsSent: EmailMessage[] = [];

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({
    database: appDb.db,
    auth: { ...testAuthOptions, email: { send: async (msg) => void emailsSent.push(msg) } },
  });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

/** CPF válido e aleatório (dígitos verificadores calculados). */
function newCpf(): string {
  const digits = Array.from({ length: 9 }, () => randomInt(0, 10));
  for (const length of [9, 10]) {
    const sum = digits.reduce((acc, d, i) => acc + d * (length + 1 - i), 0);
    digits.push(((sum * 10) % 11) % 10);
  }
  const cpf = digits.join('');
  return /^(.)\1{10}$/.test(cpf) ? newCpf() : cpf;
}

const newEmail = () => `auditoria.${randomUUID()}@teste.dev`;
const uniqueName = (label: string) => `${label} ${randomUUID().slice(0, 8)}`;

/** Formulário mínimo válido do catálogo de atividades. */
const SIMPLE_FORM: FormDefinition = {
  photos: { mode: 'optional', min: 0, max: 3 },
  description: { mode: 'optional' },
  location: { mode: 'required' },
  allowAnonymous: false,
  fields: [],
};

async function catalogGroup() {
  const [group] = await owner.db
    .insert(schema.activityGroups)
    .values({ name: uniqueName('Grupo') })
    .returning();
  return group!;
}

async function catalogActivity() {
  const group = await catalogGroup();
  const [problem] = await owner.db
    .insert(schema.problems)
    .values({ name: uniqueName('Problema') })
    .returning();
  const [activity] = await owner.db
    .insert(schema.activities)
    .values({ name: uniqueName('Atividade'), groupId: group.id })
    .returning();
  await owner.db
    .insert(schema.activityProblems)
    .values({ activityId: activity!.id, problemId: problem!.id, position: 0 });
  return activity!;
}
const newPhone = () => `+55519${String(randomInt(0, 100_000_000)).padStart(8, '0')}`;

async function newMunicipality(name: string) {
  const ibgeCode = await nextIbgeCode(owner.db);
  await owner.db.insert(municipalities).values({
    ibgeCode,
    name,
    state: 'BA',
    boundary: sql`ST_Multi(ST_MakeEnvelope(-42.6, -12.6, -42.4, -12.4, 4326))`,
  });
  return ibgeCode;
}

async function frozenAccount() {
  const cpf = newCpf();
  const email = newEmail();
  const [user] = await owner.db
    .insert(users)
    .values({ name: 'Conta Congelada', phone: newPhone(), cpf, email, accountStatus: 'frozen' })
    .returning();
  return { id: user!.id, cpf, email };
}

/** Rotas de escrita (método diferente de GET) registradas no backoffice. */
async function backofficeWriteRoutes(): Promise<string[]> {
  const routes: string[] = [];
  const probe = Fastify().withTypeProvider<ZodTypeProvider>();
  probe.setValidatorCompiler(validatorCompiler);
  probe.setSerializerCompiler(serializerCompiler);
  probe.addHook('onRoute', (route) => {
    const methods = Array.isArray(route.method) ? route.method : [route.method];
    for (const method of methods) {
      if (method !== 'GET' && method !== 'HEAD') routes.push(`${method} ${route.url}`);
    }
  });
  registerBackofficeRoutes(probe, {
    db: appDb.db,
    secret: testAuthOptions.secret,
    email: testAuthOptions.email,
    invites: { panelUrl: 'http://painel.teste', playStoreUrl: null, appStoreUrl: null },
  });
  await probe.ready();
  await probe.close();
  return routes;
}

type Call = { method: 'POST' | 'PUT' | 'PATCH' | 'DELETE'; url: string; payload?: object };
/** Uma chamada que dá certo, e os dados pessoais que ela leva (não podem ir para `details`). */
type Scenario = { call: Call; personal: string[] };

/**
 * Rotas de escrita que não alteram dados persistidos (emissão de desafio ou validação pura de
 * grafo): não gravam auditoria.
 */
const NOT_AUDITED = [
  'POST /backoffice/frozen-accounts/recovery-code',
  'POST /backoffice/tenants/:id/workflows/:workflowId/validate',
];

/** Para cada rota de escrita, monta os dados e devolve uma chamada válida. */
const SCENARIOS: Record<string, (staffId: string) => Promise<Scenario>> = {
  'POST /backoffice/tenants': async () => {
    const ibgeCode = await newMunicipality('Cidade Auditada');
    const admin = { name: 'Maria Admin', cpf: newCpf(), email: newEmail() };
    return {
      call: {
        method: 'POST',
        url: '/backoffice/tenants',
        payload: {
          ibgeCode,
          displayName: 'Prefeitura Auditada',
          centralPhone: '156',
          admin,
          contract: {
            plan: 'essential',
            includedPanelUsers: 5,
            startsOn: '2026-11-01',
            endsOn: null,
          },
        },
      },
      personal: [admin.name, admin.cpf, admin.email],
    };
  },
  'POST /backoffice/tenants/:id/status': async () => {
    const tenantId = await fx.createTenant('active');
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${tenantId}/status`,
        payload: { action: 'suspend' },
      },
      personal: [],
    };
  },
  'PUT /backoffice/tenants/:id/contract': async () => {
    const tenantId = await fx.createTenant('active');
    return {
      call: {
        method: 'PUT',
        url: `/backoffice/tenants/${tenantId}/contract`,
        payload: {
          displayName: 'Prefeitura Editada',
          centralPhone: '156',
          plan: 'complete',
          startsOn: '2026-01-01',
          endsOn: null,
          includedPanelUsers: 20,
        },
      },
      personal: [],
    };
  },
  'PUT /backoffice/tenants/:id/neighborhoods': async () => {
    const tenantId = await fx.createTenant('active');
    const ring = [
      [0, 0],
      [1, 0],
      [1, 1],
      [0, 1],
      [0, 0],
    ];
    return {
      call: {
        method: 'PUT',
        url: `/backoffice/tenants/${tenantId}/neighborhoods`,
        payload: {
          type: 'FeatureCollection',
          features: [
            {
              type: 'Feature',
              properties: { nome: 'Centro' },
              geometry: { type: 'Polygon', coordinates: [ring] },
            },
          ],
        },
      },
      personal: [],
    };
  },
  'DELETE /backoffice/tenants/:id/neighborhoods': async () => {
    const tenantId = await fx.createTenant('active');
    return {
      call: { method: 'DELETE', url: `/backoffice/tenants/${tenantId}/neighborhoods` },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/support/enter': async () => {
    const tenantId = await fx.createTenant('active');
    return {
      call: { method: 'POST', url: `/backoffice/tenants/${tenantId}/support/enter` },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/support/leave': async () => {
    const tenantId = await fx.createTenant('active');
    return {
      call: { method: 'POST', url: `/backoffice/tenants/${tenantId}/support/leave` },
      personal: [],
    };
  },
  'PUT /backoffice/city-interest/:ibgeCode/status': async () => {
    const ibgeCode = await newMunicipality('Cidade Interessada');
    await owner.db
      .insert(cityInterest)
      .values({ ibgeCode, userId: await fx.createUser('Cidadão') });
    return {
      call: {
        method: 'PUT',
        url: `/backoffice/city-interest/${ibgeCode}/status`,
        payload: { status: 'contacted' },
      },
      personal: [],
    };
  },
  'POST /backoffice/staff': async () => {
    const person = { name: 'Pessoa Nova', cpf: newCpf(), email: newEmail() };
    return {
      call: {
        method: 'POST',
        url: '/backoffice/staff',
        payload: { ...person, platformRole: 'support' },
      },
      personal: [person.name, person.cpf, person.email],
    };
  },
  'PATCH /backoffice/staff/:userId': async () => {
    const target = await fx.newStaff('support');
    const email = newEmail();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/staff/${target}`,
        payload: { name: 'Nome Trocado', email },
      },
      personal: ['Nome Trocado', email],
    };
  },
  'POST /backoffice/staff/:userId/invite': async () => {
    const target = await fx.newStaff('support');
    const email = newEmail();
    await owner.db.update(users).set({ email }).where(eq(users.id, target));
    return {
      call: { method: 'POST', url: `/backoffice/staff/${target}/invite` },
      personal: [email],
    };
  },
  'POST /backoffice/tenants/:id/managers/:userId/invite': async () => {
    const tenantId = await fx.createTenant('active');
    const adminId = await fx.newAdmin(tenantId);
    const email = newEmail();
    await owner.db.update(users).set({ email }).where(eq(users.id, adminId));
    return {
      call: { method: 'POST', url: `/backoffice/tenants/${tenantId}/managers/${adminId}/invite` },
      personal: [email],
    };
  },
  'DELETE /backoffice/staff/:userId': async () => {
    const target = await fx.newStaff('support');
    return { call: { method: 'DELETE', url: `/backoffice/staff/${target}` }, personal: [] };
  },
  'POST /backoffice/frozen-accounts/recover': async (staffId) => {
    const frozen = await frozenAccount();
    const sent = await app.inject({
      method: 'POST',
      url: '/backoffice/frozen-accounts/recovery-code',
      headers: await staffAuthHeader(appDb.db, staffId),
      payload: { cpf: frozen.cpf, tenantId: null },
    });
    expect(sent.statusCode).toBe(200);
    const message = emailsSent.findLast((m) => m.to === frozen.email)!;
    const code = /(\d{6})/.exec(message.text)![1]!;
    const email = newEmail();
    return {
      call: {
        method: 'POST',
        url: '/backoffice/frozen-accounts/recover',
        payload: { challengeId: sent.json().challengeId, code, email, tenantId: null },
      },
      personal: [frozen.cpf, frozen.email, email, code],
    };
  },
  'POST /backoffice/frozen-accounts/release-cpf': async () => {
    const frozen = await frozenAccount();
    return {
      call: {
        method: 'POST',
        url: '/backoffice/frozen-accounts/release-cpf',
        payload: { cpf: frozen.cpf, tenantId: null },
      },
      personal: [frozen.cpf, frozen.email],
    };
  },
  'POST /backoffice/tenants/:id/stations': async () => {
    const tenantId = await fx.createTenant('active');
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${tenantId}/stations`,
        payload: { name: `Secretaria Auditada ${randomUUID().slice(0, 8)}`, description: null },
      },
      personal: [],
    };
  },
  'PATCH /backoffice/tenants/:id/stations/:stationId': async () => {
    const seed = await fx.seedPanelTenant();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/tenants/${seed.tenantId}/stations/${seed.worksId}`,
        payload: { description: 'Obras auditada' },
      },
      personal: [],
    };
  },
  'POST /backoffice/department-catalog': async () => ({
    call: {
      method: 'POST',
      url: '/backoffice/department-catalog',
      payload: { name: `Catálogo Auditado ${randomUUID().slice(0, 8)}` },
    },
    personal: [],
  }),
  'PATCH /backoffice/department-catalog/:id': async () => {
    const [entry] = await owner.db
      .insert(schema.departmentCatalog)
      .values({ name: `Catálogo Editado ${randomUUID().slice(0, 8)}`, origin: 'created' })
      .returning();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/department-catalog/${entry!.id}`,
        payload: { description: 'Revisada' },
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/workflows': async () => {
    const seed = await fx.seedPanelTenant();
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        payload: { name: 'Fluxo Auditado', description: null },
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/workflows/:workflowId/clone': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const created = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name: 'Fluxo Original' },
      })
    ).json<{ id: string }>();
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/clone`,
        payload: { name: 'Fluxo Clonado', description: null },
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/workflows/:workflowId/draft': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const created = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name: 'Fluxo Draft' },
      })
    ).json<{ id: string }>();
    await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
      payload: minimalWorkflowGraph(seed.worksId),
    });
    await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
      headers,
    });
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      },
      personal: [],
    };
  },
  'PUT /backoffice/tenants/:id/workflows/:workflowId/draft': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const created = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name: 'Fluxo Edit Draft' },
      })
    ).json<{ id: string }>();
    return {
      call: {
        method: 'PUT',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
        payload: minimalWorkflowGraph(seed.worksId),
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/workflows/:workflowId/publish': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const created = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name: 'Fluxo Publicar' },
      })
    ).json<{ id: string }>();
    await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
      payload: minimalWorkflowGraph(seed.worksId),
    });
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
      },
      personal: [],
    };
  },
  'DELETE /backoffice/tenants/:id/workflows/:workflowId/draft': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const created = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name: 'Fluxo Descartar' },
      })
    ).json<{ id: string }>();
    return {
      call: {
        method: 'DELETE',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      },
      personal: [],
    };
  },
  'POST /backoffice/catalog/groups': async () => ({
    call: {
      method: 'POST',
      url: '/backoffice/catalog/groups',
      payload: { name: uniqueName('Grupo'), iconGroup: 'environment' },
    },
    personal: [],
  }),
  'PATCH /backoffice/catalog/groups/:id': async () => {
    const group = await catalogGroup();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/catalog/groups/${group.id}`,
        payload: { name: uniqueName('Grupo renomeado') },
      },
      personal: [],
    };
  },
  'POST /backoffice/catalog/problems': async () => ({
    call: {
      method: 'POST',
      url: '/backoffice/catalog/problems',
      payload: { name: uniqueName('Problema'), risk: true },
    },
    personal: [],
  }),
  'PATCH /backoffice/catalog/problems/:id': async () => {
    const [problem] = await owner.db
      .insert(schema.problems)
      .values({ name: uniqueName('Problema') })
      .returning();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/catalog/problems/${problem!.id}`,
        payload: { risk: true },
      },
      personal: [],
    };
  },
  'POST /backoffice/catalog/forms': async () => ({
    call: {
      method: 'POST',
      url: '/backoffice/catalog/forms',
      payload: { name: uniqueName('Formulário'), definition: SIMPLE_FORM },
    },
    personal: [],
  }),
  'PATCH /backoffice/catalog/forms/:id': async () => {
    const [form] = await owner.db
      .insert(schema.forms)
      .values({ name: uniqueName('Formulário'), definition: SIMPLE_FORM })
      .returning();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/catalog/forms/${form!.id}`,
        payload: { name: uniqueName('Formulário renomeado') },
      },
      personal: [],
    };
  },
  'POST /backoffice/catalog/activities': async () => {
    const group = await catalogGroup();
    const [problem] = await owner.db
      .insert(schema.problems)
      .values({ name: uniqueName('Problema') })
      .returning();
    return {
      call: {
        method: 'POST',
        url: '/backoffice/catalog/activities',
        payload: {
          name: uniqueName('Atividade'),
          icon: 'bug',
          groupId: group.id,
          zones: ['urban'],
          problemIds: [problem!.id],
          allowOther: true,
          formId: null,
          clusterRadiusM: 30,
          mode: 'request',
        },
      },
      personal: [],
    };
  },
  'PATCH /backoffice/catalog/activities/:id': async () => {
    const activity = await catalogActivity();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/catalog/activities/${activity.id}`,
        payload: { clusterRadiusM: 45 },
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/activities': async () => {
    const seed = await fx.seedPanelTenant();
    const activity = await catalogActivity();
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/activities`,
        payload: {
          items: [
            {
              activityId: activity.id,
              departmentId: seed.worksId,
              deadlineDays: 5,
              workflowId: null,
            },
          ],
        },
      },
      personal: [],
    };
  },
  'PATCH /backoffice/tenants/:id/activities/:categoryId': async () => {
    const seed = await fx.seedPanelTenant();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/tenants/${seed.tenantId}/activities/${seed.potholeId}`,
        payload: { deadlineDays: 9 },
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/workflows/:workflowId/migrate-instances': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const created = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name: 'Fluxo Migrar' },
      })
    ).json<{ id: string }>();
    await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
      payload: minimalWorkflowGraph(seed.worksId),
    });
    const pub1 = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
        headers,
      })
    ).json<{ versions: Array<{ id: string; status: string }> }>();
    const v1Id = pub1.versions.find((v) => v.status === 'published')!.id;
    await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
    });
    const pub2 = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
        headers,
      })
    ).json<{ versions: Array<{ id: string; status: string }> }>();
    const v2Id = pub2.versions.find((v) => v.status === 'published')!.id;
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/migrate-instances`,
        payload: { fromVersionId: v1Id, toVersionId: v2Id, stepMapping: {} },
      },
      personal: [],
    };
  },
  'POST /backoffice/workflow-templates': async () => ({
    call: {
      method: 'POST',
      url: '/backoffice/workflow-templates',
      payload: {
        name: `Template Auditado ${randomUUID().slice(0, 8)}`,
        description: null,
        suggestedCategory: null,
      },
    },
    personal: [],
  }),
  'PATCH /backoffice/workflow-templates/:templateId': async (staffId) => {
    const headers = await staffAuthHeader(appDb.db, staffId);
    const tpl = (
      await app.inject({
        method: 'POST',
        url: '/backoffice/workflow-templates',
        headers,
        payload: { name: `Template Editar ${randomUUID().slice(0, 8)}` },
      })
    ).json<{ id: string }>();
    return {
      call: {
        method: 'PATCH',
        url: `/backoffice/workflow-templates/${tpl.id}`,
        payload: { name: `Template Editado ${randomUUID().slice(0, 8)}` },
      },
      personal: [],
    };
  },
  'POST /backoffice/workflow-templates/:templateId/versions': async (staffId) => {
    const headers = await staffAuthHeader(appDb.db, staffId);
    const tpl = (
      await app.inject({
        method: 'POST',
        url: '/backoffice/workflow-templates',
        headers,
        payload: { name: `Template Versão ${randomUUID().slice(0, 8)}` },
      })
    ).json<{ id: string }>();
    return {
      call: {
        method: 'POST',
        url: `/backoffice/workflow-templates/${tpl.id}/versions`,
        payload: minimalTemplateGraph(),
      },
      personal: [],
    };
  },
  'POST /backoffice/tenants/:id/workflows/from-template': async (staffId) => {
    const seed = await fx.seedPanelTenant();
    const headers = await staffAuthHeader(appDb.db, staffId);
    const tpl = (
      await app.inject({
        method: 'POST',
        url: '/backoffice/workflow-templates',
        headers,
        payload: { name: `Template Aplicar ${randomUUID().slice(0, 8)}` },
      })
    ).json<{ id: string }>();
    const v2 = (
      await app.inject({
        method: 'POST',
        url: `/backoffice/workflow-templates/${tpl.id}/versions`,
        headers,
        payload: minimalTemplateGraph(),
      })
    ).json<{ versions: Array<{ id: string }> }>();
    return {
      call: {
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/from-template`,
        payload: {
          templateVersionId: v2.versions[0]!.id,
          name: 'Fluxo de Template',
          roleMapping: { Central: seed.worksId },
          publishImmediately: false,
        },
      },
      personal: [],
    };
  },
};

function minimalWorkflowGraph(stationId: string) {
  return {
    steps: [
      {
        key: 'triagem',
        name: 'Triagem',
        stepType: 'review' as const,
        departmentId: stationId,
        publicStatus: 'open' as const,
        isInitial: true,
        sortOrder: 0,
      },
      {
        key: 'concluida',
        name: 'Concluída',
        stepType: 'final' as const,
        departmentId: null,
        publicStatus: 'completed' as const,
        isInitial: false,
        sortOrder: 1,
      },
    ],
    transitions: [
      {
        key: 'concluir',
        label: 'Concluir',
        fromStepKey: 'triagem',
        toStepKey: 'concluida',
        trigger: 'manual' as const,
        allowedActors: ['manager' as const],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        sortOrder: 0,
      },
    ],
  };
}

function minimalTemplateGraph() {
  return {
    steps: [
      {
        key: 'triagem',
        name: 'Triagem',
        stepType: 'review' as const,
        stationRole: 'Central',
        publicStatus: 'open' as const,
        slaDays: null,
        isInitial: true,
        visibleToCitizen: false,
        sortOrder: 0,
      },
      {
        key: 'concluida',
        name: 'Concluída',
        stepType: 'final' as const,
        stationRole: null,
        publicStatus: 'completed' as const,
        slaDays: null,
        isInitial: false,
        visibleToCitizen: false,
        sortOrder: 1,
      },
    ],
    transitions: [
      {
        key: 'concluir',
        label: 'Concluir',
        fromStepKey: 'triagem',
        toStepKey: 'concluida',
        trigger: 'manual' as const,
        allowedActors: ['manager' as const],
        requirements: EMPTY_TRANSITION_REQUIREMENTS,
        visibleToCitizen: false,
        sortOrder: 0,
      },
    ],
  };
}

// Só chaves sem dado pessoal: rota, código IBGE, motivo, ids (o workflow e a versão de origem
// de um clone) e o nome do fluxo descartado (configuração, não pessoa; A320).
const ALLOWED_DETAIL_KEYS = [
  'route',
  'targetName',
  'ibgeCode',
  'reason',
  'sourceWorkflowId',
  'sourceVersionId',
  'fromRadiusM',
  'toRadiusM',
];

describe('auditoria das rotas do backoffice', () => {
  // Percorre todas as rotas de escrita do backoffice numa chamada só: passa dos 5 s padrão sob carga.
  it(
    'every backoffice write route records an audit event without personal data',
    { timeout: 20_000 },
    async () => {
      const routes = await backofficeWriteRoutes();
      expect(routes.length).toBeGreaterThan(0);
      // Cada rota de escrita tem cenário (ou está na lista das que não gravam), e nada sobra.
      expect(routes.filter((r) => !(r in SCENARIOS) && !NOT_AUDITED.includes(r))).toEqual([]);
      expect([...Object.keys(SCENARIOS), ...NOT_AUDITED].toSorted()).toEqual(routes.toSorted());

      for (const [route, scenario] of Object.entries(SCENARIOS)) {
        // Uma pessoa da equipe por rota: as linhas dela são só desta chamada.
        const staffId = await fx.newStaff('admin', 'Admin da Auditoria');
        const { call, personal } = await scenario(staffId);
        const before = await owner.db
          .select()
          .from(staffAuditEvents)
          .where(eq(staffAuditEvents.staffUserId, staffId));
        const response = await app.inject({
          ...call,
          headers: await staffAuthHeader(appDb.db, staffId),
        });
        expect(response.statusCode, `${route}: ${response.body}`).toBeLessThan(300);

        const after = await owner.db
          .select()
          .from(staffAuditEvents)
          .where(eq(staffAuditEvents.staffUserId, staffId));
        const written = after.filter((row) => !before.some((b) => b.id === row.id));
        expect(written.length, route).toBeGreaterThan(0);
        for (const row of written) {
          const details = (row.details ?? {}) as Record<string, unknown>;
          expect(
            Object.keys(details).filter((key) => !ALLOWED_DETAIL_KEYS.includes(key)),
            route,
          ).toEqual([]);
          const serialized = JSON.stringify(row.details).toLowerCase();
          for (const value of [...personal, 'Admin da Auditoria']) {
            expect(serialized, route).not.toContain(value.toLowerCase());
          }
        }
      }
    },
  );
});
