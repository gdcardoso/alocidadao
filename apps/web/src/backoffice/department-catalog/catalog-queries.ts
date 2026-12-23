import type { CatalogEntryCreateBody, CatalogEntryUpdateBody } from '@alocidadao/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import { useSession } from '../../session/SessionProvider';

/** Chave do catálogo no cache; a aba Secretarias da prefeitura também a invalida ao criar. */
export const DEPARTMENT_CATALOG_KEY = ['backoffice', 'department-catalog'] as const;

/** Catálogo geral de secretarias (equipe Alô Cidadão). */
export function useDepartmentCatalog() {
  const { session } = useSession();
  return useQuery({
    queryKey: DEPARTMENT_CATALOG_KEY,
    queryFn: () => session.withAuth(() => api.backofficeDepartmentCatalog()),
  });
}

type SaveVariables =
  | { kind: 'create'; body: CatalogEntryCreateBody }
  | { kind: 'update'; id: string; body: CatalogEntryUpdateBody };

/**
 * Cria ou altera uma entrada. Um nome novo vale para todas as prefeituras: além do catálogo, o
 * cache das secretarias de cada prefeitura fica velho.
 */
export function useSaveCatalogEntry() {
  const { session } = useSession();
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (variables: SaveVariables) =>
      session.withAuth(() =>
        variables.kind === 'create'
          ? api.backofficeCreateCatalogEntry(variables.body)
          : api.backofficeUpdateCatalogEntry(variables.id, variables.body),
      ),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: DEPARTMENT_CATALOG_KEY }),
        queryClient.invalidateQueries({ queryKey: ['backoffice', 'stations'] }),
      ]);
    },
  });
}
