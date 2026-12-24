import type {
  StationRow,
  VersionActiveStepsResponse,
  WorkflowDetail,
  WorkflowTemplateSummary,
} from '@alocidadao/shared';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { api } from '../../api';
import { createPanelSession } from '../../session/panel-session';
import { SessionProvider } from '../../session/SessionProvider';
import { ToastProvider } from '../../ui/Toast';
import { ApplyTemplateDialog } from '../workflows/ApplyTemplateDialog';
import { MigrateInstancesDialog } from '../workflows/MigrateInstancesDialog';
import { WorkflowTemplatesPage } from './WorkflowTemplatesPage';

vi.mock('../../api', () => ({
  api: {
    backofficeContext: vi.fn(),
    backofficeWorkflowTemplates: vi.fn(),
    backofficeCreateWorkflowTemplate: vi.fn(),
    backofficeTenantStations: vi.fn(),
    backofficeApplyWorkflowTemplate: vi.fn(),
    backofficeWorkflow: vi.fn(),
    backofficeWorkflowVersionActiveSteps: vi.fn(),
    backofficeMigrateWorkflowInstances: vi.fn(),
  },
}));

const backofficeContext = vi.mocked(api.backofficeContext);
const listTemplates = vi.mocked(api.backofficeWorkflowTemplates);
const listStations = vi.mocked(api.backofficeTenantStations);
const applyTemplate = vi.mocked(api.backofficeApplyWorkflowTemplate);
const loadWorkflow = vi.mocked(api.backofficeWorkflow);
const loadActiveSteps = vi.mocked(api.backofficeWorkflowVersionActiveSteps);
const migrateInstances = vi.mocked(api.backofficeMigrateWorkflowInstances);

const tenantId = '11111111-1111-4111-8111-111111111111';
const templateId = '22222222-2222-4222-8222-222222222222';
const tplVersionId = '33333333-3333-4333-8333-333333333333';
const centralId = '44444444-4444-4444-8444-444444444444';
const obrasId = '55555555-5555-4555-8555-555555555555';

const sampleTemplate: WorkflowTemplateSummary = {
  id: templateId,
  name: 'Buraco na via (3 postos)',
  description: 'Modelo padrão de pavimentação',
  suggestedCategory: 'Buraco na via',
  latestVersionNumber: 2,
  latestVersionId: tplVersionId,
  stationRoles: ['Central', 'Obras'],
  updatedAt: new Date().toISOString(),
};

const stations: StationRow[] = [
  {
    id: centralId,
    name: 'Prefeitura',
    kind: 'central',
    active: true,
    description: null,
    catalogId: null,
    categoryCount: 0,
    activeCategoryCount: 0,
    teamCount: 0,
    managerCount: 1,
    publishedWorkflowCount: 1,
  },
  {
    id: obrasId,
    name: 'Secretaria de Obras',
    kind: 'regular',
    active: true,
    description: null,
    catalogId: '9b1f4c2d-0000-4000-8000-000000000001',
    categoryCount: 2,
    activeCategoryCount: 2,
    teamCount: 1,
    managerCount: 1,
    publishedWorkflowCount: 1,
  },
];

function wrap(ui: React.ReactNode) {
  const session = createPanelSession({
    client: {
      panelRefresh: vi.fn(async () => ({ accessToken: 't', accessExpiresInSeconds: 900 })),
      panelLogout: vi.fn(async () => undefined),
    },
  });
  session.signIn({ accessToken: 't', accessExpiresInSeconds: 900 });
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={queryClient}>
      <SessionProvider session={session}>
        <ToastProvider>
          <MemoryRouter>{ui}</MemoryRouter>
        </ToastProvider>
      </SessionProvider>
    </QueryClientProvider>,
  );
  return userEvent.setup();
}

beforeEach(() => {
  vi.resetAllMocks();
  backofficeContext.mockResolvedValue({
    user: { id: 'u', name: 'Lucas' },
    platformRole: 'admin',
  });
  listTemplates.mockResolvedValue({ items: [sampleTemplate] });
  listStations.mockResolvedValue({ items: stations });
});

describe('WorkflowTemplatesPage & Fase 4 dialogs', () => {
  it('lists templates with station roles and allows admin to open creation dialog', async () => {
    const user = wrap(<WorkflowTemplatesPage />);
    expect(await screen.findByText('Buraco na via (3 postos)')).toBeVisible();
    expect(screen.getByText('Central')).toBeVisible();
    expect(screen.getByText('Obras')).toBeVisible();

    await user.click(screen.getByRole('button', { name: 'Novo template' }));
    expect(await screen.findByRole('dialog', { name: 'Novo template de workflow' })).toBeVisible();
  });

  it('ApplyTemplateDialog maps template roles to tenant stations and submits', async () => {
    applyTemplate.mockResolvedValue({
      id: '66666666-6666-4666-8666-666666666666',
    } as WorkflowDetail);
    const onClose = vi.fn();
    const user = wrap(<ApplyTemplateDialog tenantId={tenantId} onClose={onClose} />);

    const dialog = await screen.findByRole('dialog', {
      name: 'Criar workflow a partir de template',
    });
    const submitBtn = within(dialog).getByRole('button', { name: 'Criar workflow' });
    expect(submitBtn).toBeDisabled();

    await within(dialog).findByRole('option', { name: /Buraco na via/ });
    await user.selectOptions(within(dialog).getByLabelText('Template'), templateId);
    await within(dialog).findAllByRole('option', { name: /Secretaria de Obras/ });
    await user.selectOptions(within(dialog).getByLabelText('Secretaria para “Central”'), centralId);
    await user.selectOptions(within(dialog).getByLabelText('Secretaria para “Obras”'), obrasId);
    expect(submitBtn).toBeEnabled();

    await user.click(submitBtn);
    expect(applyTemplate).toHaveBeenCalledWith(tenantId, {
      templateVersionId: tplVersionId,
      name: 'Buraco na via (3 postos)',
      description: 'Modelo padrão de pavimentação',
      roleMapping: { Central: centralId, Obras: obrasId },
      publishImmediately: false,
    });
  });

  it('MigrateInstancesDialog pre-maps matching keys and migrates instances', async () => {
    const wfId = '77777777-7777-4777-8777-777777777777';
    const v1Id = '88888888-8888-4888-8888-888888888888';
    const v2Id = '99999999-9999-4999-8999-999999999999';
    const v1StepId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
    const v2StepId = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

    loadWorkflow.mockResolvedValue({
      id: wfId,
      name: 'Fluxo Obras',
      description: null,
      isDefault: false,
      sourceTemplateVersionId: null,
      categories: [],
      versions: [
        {
          id: v2Id,
          versionNumber: 2,
          status: 'published',
          publishedAt: new Date().toISOString(),
          publishedByName: 'Lucas',
          activeInstanceCount: 0,
          steps: [
            {
              id: v2StepId,
              key: 'triagem',
              name: 'Triagem v2',
              stepType: 'review',
              departmentId: centralId,
              departmentName: 'Prefeitura',
              useCategoryDepartment: false,
              publicStatus: 'open',
              slaDays: 2,
              isInitial: true,
              visibleToCitizen: false,
              position: null,
              sortOrder: 0,
            },
          ],
          transitions: [],
        },
      ],
    });
    const activeSteps: VersionActiveStepsResponse = {
      versionId: v1Id,
      versionNumber: 1,
      totalActive: 3,
      steps: [
        {
          stepId: v1StepId,
          stepKey: 'triagem',
          stepName: 'Triagem v1',
          stepType: 'review',
          departmentName: 'Prefeitura',
          activeCount: 3,
        },
      ],
    };
    loadActiveSteps.mockResolvedValue(activeSteps);
    migrateInstances.mockResolvedValue({ migratedCount: 3 });

    const onClose = vi.fn();
    const user = wrap(
      <MigrateInstancesDialog
        tenantId={tenantId}
        workflowId={wfId}
        fromVersionId={v1Id}
        onClose={onClose}
      />,
    );

    const dialog = await screen.findByRole('dialog', {
      name: 'Migrar ocorrências para a versão publicada',
    });
    const migrateBtn = await within(dialog).findByRole('button', { name: 'Migrar agora' });
    expect(migrateBtn).toBeEnabled();

    await user.click(migrateBtn);
    expect(migrateInstances).toHaveBeenCalledWith(tenantId, wfId, {
      fromVersionId: v1Id,
      toVersionId: v2Id,
      stepMapping: { [v1StepId]: v2StepId },
    });
    expect(onClose).toHaveBeenCalled();
  });
});
