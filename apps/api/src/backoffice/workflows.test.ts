import { createDatabase, schema } from '@alocidadao/db';
import {
  EMPTY_TRANSITION_REQUIREMENTS,
  categoryRowSchema,
  workflowDetailSchema,
  workflowValidationResultSchema,
  workflowsResponseSchema,
} from '@alocidadao/shared';
import { and, eq, sql } from 'drizzle-orm';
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
  it('etapa de campo numa secretaria só com equipe desativada acusa falta de equipe (#23)', async () => {
    const seed = await fx.seedPanelTenant();
    const teamId = await fx.addTeam(seed.tenantId, { departmentId: seed.lightsId, name: 'Luz' });
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);
    const created = workflowDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/backoffice/tenants/${seed.tenantId}/workflows`,
          headers,
          payload: { name: 'Fluxo com campo', description: null },
        })
      ).json(),
    );
    const saved = await app.inject({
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
            key: 'campo',
            name: 'Execução',
            stepType: 'field',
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
            key: 'enviar_campo',
            label: 'Enviar para o campo',
            fromStepKey: 'triagem',
            toStepKey: 'campo',
            trigger: 'manual',
            allowedActors: ['manager'],
            requirements: EMPTY_TRANSITION_REQUIREMENTS,
            sortOrder: 0,
          },
          {
            key: 'concluir',
            label: 'Concluir',
            fromStepKey: 'campo',
            toStepKey: 'concluida',
            trigger: 'manual',
            allowedActors: ['manager'],
            requirements: EMPTY_TRANSITION_REQUIREMENTS,
            sortOrder: 1,
          },
        ],
      },
    });
    expect(saved.statusCode).toBe(200);
    const issueCodes = async () =>
      workflowValidationResultSchema
        .parse(
          (
            await app.inject({
              method: 'POST',
              url: `/backoffice/tenants/${seed.tenantId}/workflows/${created.id}/validate`,
              headers,
            })
          ).json(),
        )
        .issues.map((issue) => issue.code);

    expect(await issueCodes()).not.toContain('field_station_without_team');
    await fx.deactivateTeam(seed.tenantId, teamId);
    expect(await issueCodes()).toContain('field_station_without_team');
  });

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

describe('clonar workflow no backoffice', () => {
  async function getDetail(tenantId: string, workflowId: string, headers: Record<string, string>) {
    const res = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${tenantId}/workflows/${workflowId}`,
      headers,
    });
    return workflowDetailSchema.parse(res.json());
  }

  function clone(
    tenantId: string,
    workflowId: string,
    headers: Record<string, string>,
    payload: Record<string, unknown>,
  ) {
    return app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${tenantId}/workflows/${workflowId}/clone`,
      headers,
      payload,
    });
  }

  it('clona o Fluxo padrão em rascunho, sem posto da categoria, sem categoria e sem alterar o original', async () => {
    const seed = await fx.seedPanelTenant();
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);
    const list = workflowsResponseSchema.parse(
      (
        await app.inject({
          method: 'GET',
          url: `/backoffice/tenants/${seed.tenantId}/workflows`,
          headers,
        })
      ).json(),
    );
    const defaultWf = list.items.find((w) => w.isDefault)!;
    const before = await getDetail(seed.tenantId, defaultWf.id, headers);
    const source = before.versions.find((v) => v.status === 'published')!;
    expect(source.steps.some((s) => s.useCategoryDepartment)).toBe(true);

    const res = await clone(seed.tenantId, defaultWf.id, headers, {
      name: 'Cópia do padrão',
      description: 'Para ajustar',
    });

    expect(res.statusCode).toBe(201);
    const copy = workflowDetailSchema.parse(res.json());
    expect(copy.id).not.toBe(defaultWf.id);
    expect(copy).toMatchObject({
      name: 'Cópia do padrão',
      description: 'Para ajustar',
      isDefault: false,
      categories: [],
    });
    expect(copy.versions.map((v) => [v.versionNumber, v.status])).toEqual([[1, 'draft']]);
    const draft = copy.versions[0]!;
    expect(draft.steps.map((s) => s.key)).toEqual(source.steps.map((s) => s.key));
    draft.steps.forEach((step, index) => {
      const original = source.steps[index]!;
      expect(step).toMatchObject({
        name: original.name,
        stepType: original.stepType,
        publicStatus: original.publicStatus,
        slaDays: original.slaDays,
        isInitial: original.isInitial,
        visibleToCitizen: original.visibleToCitizen,
        position: original.position,
        sortOrder: original.sortOrder,
        useCategoryDepartment: false,
        departmentId: original.useCategoryDepartment ? null : original.departmentId,
      });
    });
    const strip = (t: (typeof source.transitions)[number]) => {
      const { id: _id, fromStepId: _from, toStepId: _to, ...rest } = t;
      return rest;
    };
    // Transições com a mesma chave e ordem saem de etapas diferentes: compara sem depender do desempate.
    const byEdge = (
      a: { fromStepKey: string; key: string },
      b: { fromStepKey: string; key: string },
    ) => `${a.fromStepKey}/${a.key}`.localeCompare(`${b.fromStepKey}/${b.key}`);
    expect(draft.transitions.map(strip).toSorted(byEdge)).toEqual(
      source.transitions.map(strip).toSorted(byEdge),
    );

    // O original continua igual: mesmas versões, grafo e categorias.
    expect(await getDetail(seed.tenantId, defaultWf.id, headers)).toEqual(before);

    // A cópia do padrão só pede os postos ao validar.
    const validation = workflowValidationResultSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/backoffice/tenants/${seed.tenantId}/workflows/${copy.id}/validate`,
          headers,
        })
      ).json(),
    );
    expect(new Set(validation.issues.map((i) => i.code))).toEqual(new Set(['department_required']));

    const [audit] = await owner.db
      .select()
      .from(schema.staffAuditEvents)
      .where(
        and(
          eq(schema.staffAuditEvents.tenantId, seed.tenantId),
          eq(schema.staffAuditEvents.action, 'workflow.clone'),
        ),
      );
    expect(audit).toMatchObject({
      staffUserId: adminId,
      targetType: 'workflow',
      targetId: copy.id,
      details: { sourceWorkflowId: defaultWf.id, sourceVersionId: source.id },
    });
  });

  it('copia a versão publicada quando não há rascunho, e o rascunho quando há', async () => {
    const { seed, headers, workflowId } = await createDraftWorkflow('Fluxo Original');
    await fx.addTeam(seed.tenantId, { departmentId: seed.worksId, name: 'Equipe Obras' });
    const save = (stepName: string) =>
      app.inject({
        method: 'PUT',
        url: `/backoffice/tenants/${seed.tenantId}/workflows/${workflowId}/draft`,
        headers,
        payload: {
          steps: triageAndFinalSteps(seed.worksId).map((s) =>
            s.key === 'triagem' ? { ...s, name: stepName } : s,
          ),
          transitions: [
            {
              ...manualTransition({
                key: 'concluir',
                label: 'Concluir',
                fromStepKey: 'triagem',
                toStepKey: 'concluida',
              }),
              allowedActors: ['manager', 'tenant_admin'],
              requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true, reason: true },
              visibleToCitizen: true,
            },
          ],
        },
      });
    expect((await save('Triagem publicada')).statusCode).toBe(200);
    const published = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${workflowId}/publish`,
      headers,
    });
    expect(published.statusCode).toBe(200);

    const fromPublished = workflowDetailSchema.parse(
      (await clone(seed.tenantId, workflowId, headers, { name: 'Cópia da publicada' })).json(),
    );
    expect(fromPublished.versions[0]!.steps.find((s) => s.key === 'triagem')!.name).toBe(
      'Triagem publicada',
    );
    expect(fromPublished.versions[0]!.steps.find((s) => s.key === 'triagem')!.departmentId).toBe(
      seed.worksId,
    );
    expect(fromPublished.versions[0]!.transitions).toEqual([
      expect.objectContaining({
        key: 'concluir',
        label: 'Concluir',
        fromStepKey: 'triagem',
        toStepKey: 'concluida',
        trigger: 'manual',
        allowedActors: ['manager', 'tenant_admin'],
        requirements: { ...EMPTY_TRANSITION_REQUIREMENTS, comment: true, reason: true },
        visibleToCitizen: true,
        autoAfterDays: null,
      }),
    ]);

    const newDraft = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${workflowId}/draft`,
      headers,
    });
    expect(newDraft.statusCode).toBe(201);
    expect((await save('Triagem em rascunho')).statusCode).toBe(200);
    const fromDraft = workflowDetailSchema.parse(
      (await clone(seed.tenantId, workflowId, headers, { name: 'Cópia do rascunho' })).json(),
    );
    expect(fromDraft.versions[0]!.steps.find((s) => s.key === 'triagem')!.name).toBe(
      'Triagem em rascunho',
    );

    // O original mantém a v1 publicada e o rascunho.
    const original = await getDetail(seed.tenantId, workflowId, headers);
    expect(original.versions.map((v) => v.status).toSorted()).toEqual(['draft', 'published']);
  });

  it('espera a gravação do rascunho em andamento antes de ler o original', async () => {
    const { seed, headers, workflowId } = await createDraftWorkflow('Fluxo em edição');
    let releaseLock!: () => void;
    const lockHeld = new Promise<void>((resolve) => {
      releaseLock = resolve;
    });
    let locked!: () => void;
    const lockTaken = new Promise<void>((resolve) => {
      locked = resolve;
    });
    // Segura a linha do workflow como o salvar rascunho faz (FOR UPDATE).
    const writer = owner.db.transaction(async (tx) => {
      await tx.execute(sql`select id from workflows where id = ${workflowId} for update`);
      locked();
      await lockHeld;
    });
    await lockTaken;

    let settled = false;
    const cloning = clone(seed.tenantId, workflowId, headers, { name: 'Cópia na espera' }).then(
      (res) => {
        settled = true;
        return res;
      },
    );
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(settled).toBe(false);

    releaseLock();
    await writer;
    expect((await cloning).statusCode).toBe(201);
  });

  it('responde 409 com nome repetido, 404 para workflow de outra prefeitura ou sem versão e 403 para o suporte', async () => {
    const { seed, headers, workflowId } = await createDraftWorkflow('Fluxo Único');

    const taken = await clone(seed.tenantId, workflowId, headers, { name: 'Fluxo Único' });
    expect(taken.statusCode).toBe(409);
    expect(taken.json()).toEqual({ code: 'workflow_name_taken' });

    const other = await fx.seedPanelTenant();
    const notFound = await clone(other.tenantId, workflowId, headers, { name: 'Outra cópia' });
    expect(notFound.statusCode).toBe(404);
    expect(notFound.json()).toEqual({ code: 'workflow_not_found' });

    // Só versões arquivadas: não há o que copiar.
    await owner.db
      .update(schema.workflowVersions)
      .set({ status: 'archived' })
      .where(eq(schema.workflowVersions.workflowId, workflowId));
    const noVersion = await clone(seed.tenantId, workflowId, headers, { name: 'Sem versão' });
    expect(noVersion.statusCode).toBe(404);
    expect(noVersion.json()).toEqual({ code: 'version_not_found' });

    const supportId = await fx.newStaff('support');
    const supportHeaders = await staffAuthHeader(appDb.db, supportId);
    const forbidden = await clone(seed.tenantId, workflowId, supportHeaders, {
      name: 'Cópia do suporte',
    });
    expect(forbidden.statusCode).toBe(403);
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
