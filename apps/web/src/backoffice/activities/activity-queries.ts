import type {
  ActivityCreateInput,
  ActivityGroupCreateBody,
  ActivityGroupUpdateBody,
  ActivityUpdateBody,
  FormCreateBody,
  FormUpdateBody,
  ProblemCreateBody,
  ProblemUpdateBody,
} from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';

/**
 * Tudo do catálogo de atividades fica sob esta chave: um problema renomeado muda a lista de
 * atividades, um formulário excluído muda a contagem das atividades, e assim por diante. Salvar
 * qualquer item invalida o catálogo inteiro (são listas pequenas).
 */
export const ACTIVITY_CATALOG_KEY = ['backoffice', 'activity-catalog'] as const;

const listParams = (includeInactive: boolean) =>
  includeInactive ? { includeInactive: 'true' as const } : {};

export function useActivityGroups(includeInactive = false) {
  const { session } = useSession();
  return useQuery({
    queryKey: [...ACTIVITY_CATALOG_KEY, 'groups', includeInactive],
    queryFn: () =>
      session.withAuth(() => api.backofficeActivityGroups(listParams(includeInactive))),
  });
}

export function useProblems(includeInactive = false) {
  const { session } = useSession();
  return useQuery({
    queryKey: [...ACTIVITY_CATALOG_KEY, 'problems', includeInactive],
    queryFn: () => session.withAuth(() => api.backofficeProblems(listParams(includeInactive))),
  });
}

export function useForms(includeInactive = false) {
  const { session } = useSession();
  return useQuery({
    queryKey: [...ACTIVITY_CATALOG_KEY, 'forms', includeInactive],
    queryFn: () => session.withAuth(() => api.backofficeForms(listParams(includeInactive))),
  });
}

/** Um formulário com a definição (o editor e a pré-visualização da atividade). */
export function useFormDetail(id: string | null) {
  const { session } = useSession();
  return useQuery({
    queryKey: [...ACTIVITY_CATALOG_KEY, 'form', id],
    queryFn: () => session.withAuth(() => api.backofficeForm(id!)),
    enabled: id !== null,
  });
}

export function useActivities(includeInactive = false) {
  const { session } = useSession();
  return useQuery({
    queryKey: [...ACTIVITY_CATALOG_KEY, 'activities', includeInactive],
    queryFn: () => session.withAuth(() => api.backofficeActivities(listParams(includeInactive))),
  });
}

export function useActivityDetail(id: string | null) {
  const { session } = useSession();
  return useQuery({
    queryKey: [...ACTIVITY_CATALOG_KEY, 'activity', id],
    queryFn: () => session.withAuth(() => api.backofficeActivity(id!)),
    enabled: id !== null,
  });
}

/** Mutação que, ao dar certo, recarrega o catálogo inteiro (e a liberação nas prefeituras). */
function useCatalogMutation<V, R>(run: (variables: V) => Promise<R>) {
  const { session } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: V) => session.withAuth(() => run(variables)),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ACTIVITY_CATALOG_KEY }),
        queryClient.invalidateQueries({ queryKey: ['backoffice', 'tenant-activities'] }),
      ]);
    },
  });
}

export type SaveGroupVariables =
  | { kind: 'create'; body: ActivityGroupCreateBody }
  | { kind: 'update'; id: string; body: ActivityGroupUpdateBody };

export function useSaveGroup() {
  return useCatalogMutation((variables: SaveGroupVariables) =>
    variables.kind === 'create'
      ? api.backofficeCreateActivityGroup(variables.body)
      : api.backofficeUpdateActivityGroup(variables.id, variables.body),
  );
}

export type SaveProblemVariables =
  | { kind: 'create'; body: ProblemCreateBody }
  | { kind: 'update'; id: string; body: ProblemUpdateBody };

export function useSaveProblem() {
  return useCatalogMutation((variables: SaveProblemVariables) =>
    variables.kind === 'create'
      ? api.backofficeCreateProblem(variables.body)
      : api.backofficeUpdateProblem(variables.id, variables.body),
  );
}

export type SaveFormVariables =
  { kind: 'create'; body: FormCreateBody } | { kind: 'update'; id: string; body: FormUpdateBody };

export function useSaveForm() {
  return useCatalogMutation((variables: SaveFormVariables) =>
    variables.kind === 'create'
      ? api.backofficeCreateForm(variables.body)
      : api.backofficeUpdateForm(variables.id, variables.body),
  );
}

export type SaveActivityVariables =
  | { kind: 'create'; body: ActivityCreateInput }
  | { kind: 'update'; id: string; body: ActivityUpdateBody };

export function useSaveActivity() {
  return useCatalogMutation((variables: SaveActivityVariables) =>
    variables.kind === 'create'
      ? api.backofficeCreateActivity(variables.body)
      : api.backofficeUpdateActivity(variables.id, variables.body),
  );
}
