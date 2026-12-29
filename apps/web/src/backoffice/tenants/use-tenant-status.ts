import { useMutation, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { useSession } from '../../session/SessionProvider';
import { generalErrorMessage } from '../../teams/team-errors';
import { useToast } from '../../ui/Toast';

export type TenantStatusAction = 'activate' | 'suspend' | 'reactivate';

const NOT_READY_MESSAGE = 'Antes de ativar, libere ao menos uma atividade e cadastre uma equipe.';
const CONFLICT_MESSAGE = 'A situação da prefeitura mudou. Atualizamos a tela.';
const SUCCESS: Record<TenantStatusAction, string> = {
  activate: 'Prefeitura ativada.',
  suspend: 'Prefeitura suspensa.',
  reactivate: 'Prefeitura reativada.',
};

/**
 * Ativar, suspender e reativar a prefeitura: usada no cabeçalho da P3 (ativar e reativar) e na
 * aba Contrato (suspender). `onSettled` fecha a confirmação de quem chamou.
 */
export function useTenantStatusChange(tenantId: string, onSettled: () => void) {
  const { session } = useSession();
  const toast = useToast();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (action: TenantStatusAction) =>
      session.withAuth(() => api.backofficeSetTenantStatus(tenantId, { action })),
    onSuccess: async (_result, action) => {
      onSettled();
      await queryClient.invalidateQueries({ queryKey: ['backoffice'] });
      toast.show(SUCCESS[action]);
    },
    onError: async (error) => {
      onSettled();
      const code = errorCode(error);
      if (code === 'tenant_not_ready') {
        toast.show(NOT_READY_MESSAGE);
      } else if (code === 'tenant_status_conflict') {
        toast.show(CONFLICT_MESSAGE);
        await queryClient.invalidateQueries({ queryKey: ['backoffice'] });
      } else {
        toast.show(generalErrorMessage(error));
      }
    },
  });
}
