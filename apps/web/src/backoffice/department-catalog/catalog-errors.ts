import type { CatalogEntry } from '@alocidadao/shared';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { generalErrorMessage } from '../../teams/team-errors';
import { tenantCountLabel } from './catalog-labels';

/** Onde a recusa aparece no diálogo do catálogo: sob o nome ou no rodapé. */
export interface CatalogErrorMessage {
  field: 'name' | 'general';
  text: string;
}

/** Recusas que indicam lista velha: a página recarrega o catálogo depois de mostrá-las. */
export function isStaleCatalogRefusal(error: unknown): boolean {
  const code = errorCode(error);
  return code === 'catalog_in_use' || code === 'catalog_entry_not_found';
}

/** Texto em português das recusas da API do catálogo. */
export function catalogErrorMessage(
  error: unknown,
  entry?: Pick<CatalogEntry, 'tenantCount'>,
): CatalogErrorMessage {
  switch (errorCode(error)) {
    case 'catalog_name_taken':
      return { field: 'name', text: 'Já existe uma secretaria com este nome no catálogo.' };
    case 'reserved_name':
      return {
        field: 'name',
        text: '“Prefeitura” é o nome da secretaria central, que cada prefeitura já tem e fica fora do catálogo.',
      };
    case 'department_name_taken':
      return {
        field: 'name',
        text: 'Uma prefeitura que usa esta secretaria já tem outra com este nome (a central). Escolha outro nome.',
      };
    case 'catalog_in_use':
      return {
        field: 'general',
        text:
          entry && entry.tenantCount > 0
            ? `Não dá para desativar: ${tenantCountLabel(entry.tenantCount)} ainda ${entry.tenantCount === 1 ? 'usa' : 'usam'} esta secretaria. Desligue-a dessas prefeituras antes.`
            : 'Não dá para desativar: alguma prefeitura ainda usa esta secretaria.',
      };
    case 'catalog_entry_not_found':
      return {
        field: 'general',
        text: 'Esta secretaria não está mais no catálogo. Recarregue a página.',
      };
    default:
      return { field: 'general', text: generalErrorMessage(error) };
  }
}
