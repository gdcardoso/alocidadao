import { createDatabase, schema, withContext } from '@alocidadao/db';
import {
  BURACO_TEMPLATE_DEFINITION,
  BURACO_TEMPLATE_NAME,
  tenantActivitySchema,
  EMPTY_TRANSITION_REQUIREMENTS,
  migrateInstancesResponseSchema,
  teamOptionsResponseSchema,
  versionActiveStepsResponseSchema,
  workflowDetailSchema,
  workflowTemplateDetailSchema,
  workflowTemplatesResponseSchema,
} from '@alocidadao/shared';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from '../app.js';
import { panelAuthHeader, staffAuthHeader } from '../test/panel.js';
import { panelFixtures } from '../test/panel-fixtures.js';
import { testAuthOptions } from '../test/session.js';
import { API_TEST_APP_URL, API_TEST_OWNER_URL } from '../test/urls.js';

const { categories, occurrenceStepEvents, occurrenceWorkflows, workOrders } = schema;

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

describe('templates de workflow e migração entre versões', () => {
  it('creates template, publishes version, applies to tenant with role mapping and migrates active instances', async () => {
    const seed = await fx.seedPanelTenant();
    const teamId = await fx.addTeam(seed.tenantId, {
      departmentId: seed.worksId,
      name: 'Equipe Obras',
    });
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);

    // 1. Cria template no catálogo global
    const tplCreate = await app.inject({
      method: 'POST',
      url: '/backoffice/workflow-templates',
      headers,
      payload: {
        name: `Template Buraco ${Date.now()}`,
        description: 'Fluxo modelo em dois postos',
        suggestedCategory: 'Buraco na via',
      },
    });
    expect(tplCreate.statusCode).toBe(201);
    const tpl = workflowTemplateDetailSchema.parse(tplCreate.json());
    expect(tpl.versions).toHaveLength(1);

    // 2. Publica v2 do template com 2 papéis de posto: Central e Obras
    const v2Res = await app.inject({
      method: 'POST',
      url: `/backoffice/workflow-templates/${tpl.id}/versions`,
      headers,
      payload: {
        steps: [
          {
            key: 'triagem',
            name: 'Triagem',
            stepType: 'review',
            stationRole: 'Central',
            publicStatus: 'open',
            slaDays: 2,
            isInitial: true,
            visibleToCitizen: false,
            sortOrder: 0,
          },
          {
            key: 'campo',
            name: 'Execução',
            stepType: 'field',
            stationRole: 'Obras',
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
            stationRole: null,
            publicStatus: 'completed',
            slaDays: null,
            isInitial: false,
            visibleToCitizen: false,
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
            visibleToCitizen: false,
            sortOrder: 0,
          },
          {
            key: 'finalizar',
            label: 'Finalizar',
            fromStepKey: 'campo',
            toStepKey: 'concluida',
            trigger: 'field_complete',
            allowedActors: ['field_agent'],
            requirements: EMPTY_TRANSITION_REQUIREMENTS,
            visibleToCitizen: false,
            sortOrder: 0,
          },
        ],
      },
    });
    expect(v2Res.statusCode).toBe(201);
    const tplV2 = workflowTemplateDetailSchema.parse(v2Res.json());
    const versionV2Id = tplV2.versions[0]!.id;

    // Lista templates mostra stationRoles extraídos
    const listRes = await app.inject({
      method: 'GET',
      url: '/backoffice/workflow-templates',
      headers,
    });
    expect(listRes.statusCode).toBe(200);
    const foundSummary = workflowTemplatesResponseSchema
      .parse(listRes.json())
      .items.find((item) => item.id === tpl.id);
    expect(foundSummary?.stationRoles).toEqual(['Central', 'Obras']);

    // 3. Aplica template na prefeitura mapeando Central -> lightsId e Obras -> worksId
    const appliedRes = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/from-template`,
      headers,
      payload: {
        templateVersionId: versionV2Id,
        name: 'Buraco via Template',
        roleMapping: {
          Central: seed.lightsId,
          Obras: seed.worksId,
        },
        publishImmediately: true,
      },
    });
    expect(appliedRes.statusCode).toBe(201);
    const wf = workflowDetailSchema.parse(appliedRes.json());
    expect(wf.sourceTemplateVersionId).toBe(versionV2Id);
    const v1 = wf.versions[0]!;
    expect(v1.status).toBe('published');
    const v1FieldStep = v1.steps.find((s) => s.key === 'campo')!;

    // Cria uma ocorrência ativa em v1 na etapa 'campo' com OS ativa
    await withContext(owner.db, { tenantId: seed.tenantId }, async (tx) => {
      await tx
        .update(categories)
        .set({ workflowId: wf.id })
        .where(eq(categories.id, seed.potholeId));
    });
    const occId = await fx.addOccurrence(seed.tenantId, {
      categoryId: seed.potholeId,
      at: { lat: -23.2, lng: -47.2 },
      status: 'in_progress',
    });
    await fx.addRequest(seed.tenantId, {
      occurrenceId: occId,
      categoryId: seed.potholeId,
      citizenId: seed.citizenId,
      at: { lat: -23.2, lng: -47.2 },
      status: 'in_progress',
    });
    const [woId, instanceId] = await withContext(
      owner.db,
      { tenantId: seed.tenantId },
      async (tx) => {
        const [wo] = await tx
          .insert(workOrders)
          .values({ tenantId: seed.tenantId, occurrenceId: occId, teamId, status: 'assigned' })
          .returning({ id: workOrders.id });
        const [inst] = await tx
          .insert(occurrenceWorkflows)
          .values({
            tenantId: seed.tenantId,
            occurrenceId: occId,
            versionId: v1.id,
            currentStepId: v1FieldStep.id,
            currentDepartmentId: seed.worksId,
          })
          .returning({ id: occurrenceWorkflows.id });
        return [wo!.id, inst!.id] as const;
      },
    );

    // 4. Cria e publica v2 do workflow (v1 vira archived com 1 instância ativa)
    await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${wf.id}/draft`,
      headers,
    });
    const pubV2 = workflowDetailSchema.parse(
      (
        await app.inject({
          method: 'POST',
          url: `/backoffice/tenants/${seed.tenantId}/workflows/${wf.id}/publish`,
          headers,
        })
      ).json(),
    );
    const v2 = pubV2.versions.find((v) => v.status === 'published')!;
    const v2TriagemStep = v2.steps.find((s) => s.key === 'triagem')!;

    // Consulta active-steps da v1 arquivada
    const activeStepsRes = await app.inject({
      method: 'GET',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${wf.id}/versions/${v1.id}/active-steps`,
      headers,
    });
    expect(activeStepsRes.statusCode).toBe(200);
    const activeSteps = versionActiveStepsResponseSchema.parse(activeStepsRes.json());
    expect(activeSteps.totalActive).toBe(1);
    expect(activeSteps.steps[0]!.stepId).toBe(v1FieldStep.id);

    // 5. Migra instância da etapa 'campo' (v1) para 'triagem' (v2): cancela OS ativa e registra version_migrate
    const migRes = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/${wf.id}/migrate-instances`,
      headers,
      payload: {
        fromVersionId: v1.id,
        toVersionId: v2.id,
        stepMapping: { [v1FieldStep.id]: v2TriagemStep.id },
      },
    });
    expect(migRes.statusCode).toBe(200);
    expect(migrateInstancesResponseSchema.parse(migRes.json()).migratedCount).toBe(1);

    const check = await withContext(owner.db, { tenantId: seed.tenantId }, async (tx) => {
      const [inst] = await tx
        .select()
        .from(occurrenceWorkflows)
        .where(eq(occurrenceWorkflows.id, instanceId));
      const [wo] = await tx.select().from(workOrders).where(eq(workOrders.id, woId));
      const events = await tx
        .select()
        .from(occurrenceStepEvents)
        .where(eq(occurrenceStepEvents.instanceId, instanceId));
      return { inst, wo, events };
    });

    expect(check.inst!.versionId).toBe(v2.id);
    expect(check.inst!.currentStepId).toBe(v2TriagemStep.id);
    expect(check.wo!.status).toBe('cancelled');
    expect(check.events.some((e) => e.eventKind === 'version_migrate')).toBe(true);
  });
});

describe('modelo "Buraco na via" (#11)', () => {
  it('está no catálogo, aplica com Central e Obras, exige foto na conclusão em campo e liga à categoria', async () => {
    const seed = await fx.seedPanelTenant();
    // A etapa de campo exige equipe na secretaria (regra do publicador).
    const worksTeamId = await fx.addTeam(seed.tenantId, {
      departmentId: seed.worksId,
      name: 'Equipe Obras',
    });
    const adminId = await fx.newStaff('admin');
    const headers = await staffAuthHeader(appDb.db, adminId);

    // Catálogo: o modelo gravado pela migração 0061, com a versão 1 e os dois papéis.
    const list = await app.inject({
      method: 'GET',
      url: '/backoffice/workflow-templates',
      headers,
    });
    expect(list.statusCode).toBe(200);
    const summary = workflowTemplatesResponseSchema
      .parse(list.json())
      .items.find((item) => item.name === BURACO_TEMPLATE_NAME);
    expect(summary).toMatchObject({
      // A 0073 passou a sugestão para a atividade do catálogo.
      suggestedCategory: 'Pavimentação e Vias',
      // A 2 traz a pendência da concessionária (#14, migração 0064).
      latestVersionNumber: 2,
      stationRoles: ['Central', 'Obras'],
    });

    // Antes de aplicar, a categoria segue no fluxo que já tinha (RF-16).
    const before = await owner.db
      .select({ workflowId: categories.workflowId })
      .from(categories)
      .where(eq(categories.id, seed.potholeId));
    // A prefeitura de teste não liga a categoria a um workflow próprio: ela segue no padrão.
    expect(before).toEqual([{ workflowId: null }]);

    // Aplicação: o papel Central vai para Iluminação (a prefeitura de teste não tem central) e Obras para Obras.
    const applied = await app.inject({
      method: 'POST',
      url: `/backoffice/tenants/${seed.tenantId}/workflows/from-template`,
      headers,
      payload: {
        templateVersionId: summary!.latestVersionId,
        name: 'Buraco na via',
        roleMapping: { Central: seed.lightsId, Obras: seed.worksId },
        publishImmediately: true,
      },
    });
    expect(applied.statusCode, applied.body).toBe(201);
    const workflow = workflowDetailSchema.parse(applied.json());
    const version = workflow.versions[0]!;
    expect(version.status).toBe('published');

    // As etapas do PRD (RF-14), com a análise na central e o serviço em Obras.
    expect(version.steps.map((step) => step.key).toSorted()).toEqual(
      BURACO_TEMPLATE_DEFINITION.steps.map((step) => step.key).toSorted(),
    );
    const stepByKey = new Map(version.steps.map((step) => [step.key, step]));
    expect(stepByKey.get('triagem')?.departmentId).toBe(seed.lightsId);
    expect(stepByKey.get('revisao')?.departmentId).toBe(seed.lightsId);
    expect(stepByKey.get('execucao')?.departmentId).toBe(seed.worksId);
    expect(stepByKey.get('impedimento')?.departmentId).toBe(seed.worksId);
    // #14: a espera pela concessionária fica com Obras, sem prazo.
    expect(stepByKey.get('pendente_concessionaria')).toMatchObject({
      departmentId: seed.worksId,
      publicStatus: 'pending_utility',
      slaDays: null,
    });
    expect(stepByKey.get('confirmacao')?.stepType).toBe('citizen');
    for (const key of ['concluida', 'recusada', 'cancelada'])
      expect(stepByKey.get(key)?.stepType).toBe('final');

    // A conclusão em campo exige a foto do serviço.
    const fieldComplete = version.transitions.filter(
      (transition) => transition.trigger === 'field_complete',
    );
    expect(fieldComplete).toHaveLength(1);
    for (const transition of fieldComplete) expect(transition.requirements.photo).toBe(true);

    // Aplicar não religa nenhuma categoria.
    const untouched = await owner.db
      .select({ workflowId: categories.workflowId })
      .from(categories)
      .where(eq(categories.id, seed.potholeId));
    expect(untouched).toEqual(before);

    // Ligação pela liberação da atividade na prefeitura (catálogo de atividades, tarefa 2.0).
    const linked = await app.inject({
      method: 'PATCH',
      url: `/backoffice/tenants/${seed.tenantId}/activities/${seed.potholeId}`,
      headers,
      payload: { workflowId: workflow.id },
    });
    expect(linked.statusCode, linked.body).toBe(200);
    expect(tenantActivitySchema.parse(linked.json())).toMatchObject({
      workflowId: workflow.id,
      workflowName: 'Buraco na via',
    });

    // BUG-01: atribuir pela Triagem (na central) oferece e aceita só as equipes de Obras, a
    // secretaria da Execução, que é o destino de "Atribuir a uma equipe".
    const centralTeamId = await fx.addTeam(seed.tenantId, {
      departmentId: seed.lightsId,
      name: 'Equipe da Central',
    });
    const tenantAdminId = await fx.newAdmin(seed.tenantId);
    const panel = await panelAuthHeader(appDb.db, tenantAdminId, seed.tenantId);
    const occurrenceId = await fx.addOccurrence(seed.tenantId, {
      categoryId: seed.potholeId,
      at: { lat: -23.2, lng: -47.2 },
    });
    const opened = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${occurrenceId}/workflow`,
      headers: panel,
    });
    expect(opened.statusCode, opened.body).toBe(200);
    expect(opened.json()).toMatchObject({ currentStep: { key: 'triagem' } });

    const options = await app.inject({
      method: 'GET',
      url: `/panel/occurrences/${occurrenceId}/teams`,
      headers: panel,
    });
    expect(options.statusCode, options.body).toBe(200);
    const teamOptions = teamOptionsResponseSchema.parse(options.json());
    expect(teamOptions.departmentName).toBe('Obras');
    expect(teamOptions.items.map((team) => team.id)).toEqual([worksTeamId]);

    const dueDate = teamOptions.defaultDueDate;
    const wrong = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occurrenceId}/assign`,
      headers: panel,
      payload: { teamId: centralTeamId, dueDate, instructions: null },
    });
    expect(wrong.statusCode, wrong.body).toBe(422);
    expect(wrong.json()).toMatchObject({ code: 'team_not_eligible' });

    const assigned = await app.inject({
      method: 'POST',
      url: `/panel/occurrences/${occurrenceId}/assign`,
      headers: panel,
      payload: { teamId: worksTeamId, dueDate, instructions: null },
    });
    expect(assigned.statusCode, assigned.body).toBe(200);
    const [instance] = await owner.db
      .select({ departmentId: occurrenceWorkflows.currentDepartmentId })
      .from(occurrenceWorkflows)
      .where(eq(occurrenceWorkflows.occurrenceId, occurrenceId));
    expect(instance?.departmentId).toBe(seed.worksId);
    const [order] = await owner.db
      .select({ teamId: workOrders.teamId })
      .from(workOrders)
      .where(eq(workOrders.occurrenceId, occurrenceId));
    expect(order?.teamId).toBe(worksTeamId);
  });
});
