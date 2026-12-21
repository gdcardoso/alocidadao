import { createDatabase } from '@alocidadao/db';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  categoryRowSchema,
  workflowDetailSchema,
  workflowValidationResultSchema,
  workflowsResponseSchema,
} from '@alocidadao/shared';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const owner = createDatabase(API_TEST_OWNER_URL);
const appDb = createDatabase(API_TEST_APP_URL);
const fx = panelFixtures(owner.db);

let app: Awaited<ReturnType<typeof buildApp>>;

beforeAll(async () => {
  app = await buildApp({ database: appDb.db, auth: testAuthOptions });
});

afterAll(async () => {
  await app.close();
  await owner.pool.end();
  await appDb.pool.end();
});

describe('workflows no backoffice', () => {
  it('creates draft, validates, blocks invalid publish, publishes valid v1, versions v2 and assigns category', async () => {
    const seed = await fx.seedPanelTenant();
    await fx.addTeam(seed.tenantId, { departmentId: seed.worksId, name: 'Equipe Obras' });
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);

    // 1. Cria workflow (nasce com v1 draft)
    const createdRes = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows`,
      headers,
      payload: { name: 'Fluxo Buraco Custom', description: 'Com triagem e execução' },
    });
    expect(createdRes.statusCode).toBe(201);
    const created = workflowDetailSchema.parse(createdRes.json());
    expect(created.versions).toHaveLength(1);
    expect(created.versions[0]!.status).toBe('draft');

    // Não permite vincular categoria a workflow ainda sem versão publicada
    const assignUnpublished = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/categories/${seed.potholeId}/workflow`,
      headers,
      payload: { workflowId: created.id },
    });
    expect(assignUnpublished.statusCode).toBe(422);
    expect(assignUnpublished.json()).toEqual({ code: 'workflow_not_published' });

    // 2. Salva rascunho inválido (etapa sem caminho até final) -> publish bloqueado com 422
    const invalidSave = await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
      payload: {
        steps: [
          {
            key: 'triagem',
            name: 'Triagem',
            stepType: 'review',
            departmentId: seed.worksId,
            publicStatus: 'open',
            isInitial: true,
            sortOrder: 0,
          },
          {
            key: 'presa',
            name: 'Sem saída',
            stepType: 'review',
            departmentId: seed.lightsId,
            publicStatus: 'in_progress',
            isInitial: false,
            sortOrder: 1,
          },
          {
            key: 'concluida',
            name: 'Concluída',
            stepType: 'final',
            departmentId: null,
            publicStatus: 'completed',
            isInitial: false,
            sortOrder: 2,
          },
        ],
        transitions: [
          {
            key: 'ir_presa',
            label: 'Ir para sem saída',
            fromStepKey: 'triagem',
            toStepKey: 'presa',
            trigger: 'manual',
            allowedActors: ['manager'],
            requirements: EMPTY_TRANSITION_REQUIREMENTS,
            sortOrder: 0,
          },
        ],
      },
    });
    expect(invalidSave.statusCode).toBe(200);

    const validation = workflowValidationResultSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/validate`,
          headers,
        })
      ).json(),
    );
    expect(validation.valid).toBe(false);

    const blockedPublish = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
      headers,
    });
    expect(blockedPublish.statusCode).toBe(422);
    expect(blockedPublish.json().code).toBe('workflow_invalid');

    // 3. Salva rascunho válido e publica v1
    await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
      payload: {
        steps: [
          {
            key: 'triagem',
            name: 'Triagem',
            stepType: 'review',
            departmentId: seed.worksId,
            publicStatus: 'open',
            slaDays: 2,
            isInitial: true,
            sortOrder: 0,
          },
          {
            key: 'campo',
            name: 'Execução',
            stepType: 'field',
            departmentId: seed.worksId,
            publicStatus: 'in_progress',
            slaDays: 5,
            isInitial: false,
            visibleToCitizen: true,
            sortOrder: 1,
          },
          {
            key: 'concluida',
            name: 'Concluída',
            stepType: 'final',
            departmentId: null,
            publicStatus: 'completed',
            isInitial: false,
            sortOrder: 2,
          },
        ],
        transitions: [
          {
            key: 'enviar_campo',
            label: 'Enviar para campo',
            fromStepKey: 'triagem',
            toStepKey: 'campo',
            trigger: 'manual',
            allowedActors: ['manager', 'tenant_admin'],
            requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, team: true, dueDate: true },
            sortOrder: 0,
          },
          {
            key: 'concluir_campo',
            label: 'Concluir',
            fromStepKey: 'campo',
            toStepKey: 'concluida',
            trigger: 'field_complete',
            allowedActors: ['field_agent'],
            requirements: EMPTY_TRANSITION_REQUIREMENTS,
            sortOrder: 0,
          },
        ],
      },
    });

    const pubV1 = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
      headers,
    });
    expect(pubV1.statusCode).toBe(200);
    const v1Detail = workflowDetailSchema.parse(pubV1.json());
    expect(v1Detail.versions[0]!.status).toBe('published');
    expect(v1Detail.versions[0]!.versionNumber).toBe(1);

    // 4. Vincula categoria ao workflow publicado
    const assigned = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/categories/${seed.potholeId}/workflow`,
      headers,
      payload: { workflowId: created.id },
    });
    expect(assigned.statusCode).toBe(200);
    expect(categoryRowSchema.parse(assigned.json()).workflowId).toBe(created.id);

    // 5. Abre rascunho v2 a partir da v1 publicada, publica v2 -> v1 vira archived
    const draftV2 = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/draft`,
      headers,
    });
    expect(draftV2.statusCode).toBe(201);
    expect(workflowDetailSchema.parse(draftV2.json()).versions[0]!.versionNumber).toBe(2);

    const pubV2 = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/publish`,
      headers,
    });
    expect(pubV2.statusCode).toBe(200);
    const v2Detail = workflowDetailSchema.parse(pubV2.json());
    expect(v2Detail.versions.map((v) => [v.versionNumber, v.status])).toEqual([
      [2, 'published'],
      [1, 'archived'],
    ]);

    // Lista de workflows inclui padrão + customizado
    const list = workflowsResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/backoffice/tenants/${seed.tenantId}/workflows`,
          headers,
        })
      ).json(),
    );
    expect(list.items.some((w) => w.id === created.id && w.publishedVersionNumber === 2)).toBe(
      true,
    );
  });

  it('refuses a draft with a repeated transition key with 422 and readable issues instead of 500', async () => {
    const { seed, headers, workflowId } = await createDraftWorkflow('Fluxo com chave repetida');
    const transition = (label: string) =>
      manualTransition({ key: 'acao_1', label, fromStepKey: 'triagem', toStepKey: 'concluida' });

    const res = await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${workflowId}/draft`,
      headers,
      payload: {
        steps: triageAndFinalSteps(seed.worksId),
        transitions: [transition('Concluir'), transition('Encerrar')],
      },
    });

    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.code).toBe('invalid_step_reference');
    expect(body.issues).toEqual([
      expect.objectContaining({
        code: 'duplicate_transition_key',
        stepKey: 'triagem',
        transitionKey: 'acao_1',
      }),
    ]);
  });

  it('refuses a draft whose transition points to a missing step with 422 and readable issues', async () => {
    const { seed, headers, workflowId } = await createDraftWorkflow(
      'Fluxo com destino inexistente',
    );

    const res = await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${workflowId}/draft`,
      headers,
      payload: {
        steps: triageAndFinalSteps(seed.worksId),
        transitions: [
          manualTransition({
            key: 'acao_1',
            label: 'Mandar para execução',
            fromStepKey: 'triagem',
            toStepKey: 'execucao',
          }),
        ],
      },
    });

    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.code).toBe('invalid_step_reference');
    expect(body.issues).toEqual([
      expect.objectContaining({
        code: 'unknown_step_ref',
        stepKey: 'triagem',
        transitionKey: 'acao_1',
        message: expect.stringContaining('"execucao"'),
      }),
    ]);
  });

  it('refuses a draft with a repeated step key with 422 and readable issues', async () => {
    const { seed, headers, workflowId } = await createDraftWorkflow('Fluxo com etapa repetida');
    const [triage, final] = triageAndFinalSteps(seed.worksId);

    const res = await app.inject({
      method: 'PUT',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${workflowId}/draft`,
      headers,
      payload: {
        steps: [triage, final, { ...final, name: 'Concluída de novo', sortOrder: 2 }],
        transitions: [
          manualTransition({
            key: 'acao_1',
            label: 'Concluir',
            fromStepKey: 'triagem',
            toStepKey: 'concluida',
          }),
        ],
      },
    });

    expect(res.statusCode).toBe(422);
    const body = res.json();
    expect(body.code).toBe('invalid_step_reference');
    expect(body.issues).toEqual([
      expect.objectContaining({ code: 'duplicate_step_key', stepKey: 'concluida' }),
    ]);
  });
});

async function createDraftWorkflow(name: string) {
  const seed = await fx.seedPanelTenant();
  const adminId = await fx.newStaff('admin');
  const headers = await staffAuthHeader(appDb.db, adminId);
  const created = workflowDetailSchema.parse(
    (
      await app.inject({
        method: 'POST',
        url: `/backoffice/tenants/${seed.tenantId}/workflows`,
        headers,
        payload: { name },
      })
    ).json(),
  );
  return { seed, headers, workflowId: created.id };
}

function triageAndFinalSteps(departmentId: string) {
  return [
    {
      key: 'triagem',
      name: 'Triagem',
      stepType: 'review',
      departmentId,
      publicStatus: 'open',
      isInitial: true,
      sortOrder: 0,
    },
    {
      key: 'concluida',
      name: 'Concluída',
      stepType: 'final',
      departmentId: null,
      publicStatus: 'completed',
      isInitial: false,
      sortOrder: 1,
    },
  ];
}

function manualTransition(input: {
  key: string;
  label: string;
  fromStepKey: string;
  toStepKey: string;
}) {
  return {
    ...input,
    trigger: 'manual',
    allowedActors: ['manager'],
    requirements: EMPTY_TRANSITION_REQUIREMENTS,
  };
}
