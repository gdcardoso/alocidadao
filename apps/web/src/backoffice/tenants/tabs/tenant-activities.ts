import type {
  TenantActivitiesResponse,
  TenantActivityReleaseBody,
  TenantActivityUpdateBody,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../../api';
import { errorCode } from '../../../occurrence/use-occurrence-actions';
import { useSession } from '../../../session/SessionProvider';
import { generalErrorMessage } from '../../../teams/team-errors';
import { ApiError } from '@alocidadao/api-client';

/** O catálogo (`ACTIVITY_CATALOG_KEY`) invalida esta chave quando uma atividade muda. */
export const tenantActivitiesKey = (tenantId: string) =>
  ['backoffice', 'tenant-activities', tenantId] as const;

export function useTenantActivities(tenantId: string) {
  const { session } = useSession();
  return useQuery({
    queryKey: tenantActivitiesKey(tenantId),
    queryFn: () => session.withAuth(() => api.backofficeTenantActivities(tenantId)),
  });
}

function useInvalidate(tenantId: string) {
  const queryClient = useQueryClient();
  return () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: tenantActivitiesKey(tenantId) }),
      // A aba Workflows mostra as atividades ligadas a cada fluxo; a Visão geral conta as liberadas.
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'workflows', tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'tenant', tenantId] }),
      queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations', tenantId] }),
    ]);
}

export function useReleaseActivities(tenantId: string) {
  const { session } = useSession();
  const invalidate = useInvalidate(tenantId);
  return useMutation({
    mutationFn: (body: TenantActivityReleaseBody) =>
      session.withAuth(() => api.backofficeReleaseActivities(tenantId, body)),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

export function useUpdateTenantActivity(tenantId: string) {
  const { session } = useSession();
  const invalidate = useInvalidate(tenantId);
  return useMutation({
    mutationFn: ({ categoryId, body }: { categoryId: string; body: TenantActivityUpdateBody }) =>
      session.withAuth(() => api.backofficeUpdateTenantActivity(tenantId, categoryId, body)),
    onSuccess: async () => {
      await invalidate();
    },
  });
}

function refusalActivityId(error: unknown): string | undefined {
  if (!(error instanceof ApiError) || typeof error.body !== 'object' || error.body === null) {
    return undefined;
  }
  const value = (error.body as { activityId?: unknown }).activityId;
  return typeof value === 'string' ? value : undefined;
}

/** Recusas da liberação em português; `names` acha o nome da atividade recusada do lote. */
export function tenantActivityErrorMessage(
  error: unknown,
  data?: Pick<TenantActivitiesResponse, 'available' | 'items'>,
): string {
  const activityId = refusalActivityId(error);
  const name =
    (activityId &&
      (data?.available.find((item) => item.activityId === activityId)?.name ??
        data?.items.find((item) => item.activityId === activityId)?.name)) ||
    'Uma das atividades';
  switch (errorCode(error)) {
    case 'activity_already_released':
      return `${name} já está liberada nesta prefeitura. A lista foi atualizada; marque de novo.`;
    case 'activity_unavailable':
      return `${name} saiu do catálogo. A lista foi atualizada; marque de novo.`;
    case 'activity_inactive':
      return 'A atividade foi excluída do catálogo: a liberação não pode ser religada.';
    case 'department_missing':
      return 'Ligue ao menos uma secretaria na aba Secretarias antes de liberar.';
    case 'department_unavailable':
      return 'A secretaria escolhida não está ligada nesta prefeitura. Escolha outra.';
    case 'workflow_not_found':
    case 'workflow_not_published':
      return 'O workflow escolhido não está publicado. Escolha outro ou o padrão.';
    case 'link_field_invalid':
      return 'O formulário da atividade mudou e um dos links não existe mais. Recarregue a página.';
    case 'category_not_found':
      return 'Esta liberação não existe mais. Recarregue a página.';
    default:
      return generalErrorMessage(error);
  }
}
