import { ApiError } from '@alocidadao/api-client';
import { activityCatalogRefusalSchema, type ActivityCatalogRefusal } from '@alocidadao/shared';
import { errorCode } from '../../occurrence/use-occurrence-actions';
import { generalErrorMessage } from '../../teams/team-errors';

/** Onde a recusa aparece: sob o nome ou no rodapé. */
export interface CatalogRefusalMessage {
  field: 'name' | 'general';
  text: string;
}

export type CatalogItemKind = 'group' | 'problem' | 'form' | 'activity';

const NAME_TAKEN: Record<CatalogItemKind, string> = {
  group: 'Já existe uma categoria interna com este nome.',
  problem: 'Já existe um problema com este nome no catálogo.',
  form: 'Já existe um formulário com este nome.',
  activity: 'Já existe uma atividade com este nome.',
};

const NOT_FOUND: Record<CatalogItemKind, string> = {
  group: 'Esta categoria interna não existe mais. Recarregue a página.',
  problem: 'Este problema não existe mais. Recarregue a página.',
  form: 'Este formulário não existe mais. Recarregue a página.',
  activity: 'Esta atividade não existe mais. Recarregue a página.',
};

/** O corpo da recusa (`existing`, `inUse`, `problemName`), quando a API mandou. */
export function catalogRefusal(error: unknown): ActivityCatalogRefusal | null {
  if (!(error instanceof ApiError)) return null;
  const parsed = activityCatalogRefusalSchema.safeParse(error.body);
  return parsed.success ? parsed.data : null;
}

/** Nomes das atividades que ainda usam o item, quando a recusa os trouxe. */
export function refusalActivities(error: unknown): string[] {
  return catalogRefusal(error)?.inUse?.activities.map((activity) => activity.name) ?? [];
}

/** Texto em português das recusas do catálogo de atividades. */
export function catalogErrorMessage(error: unknown, kind: CatalogItemKind): CatalogRefusalMessage {
  const code = errorCode(error);
  const refusal = catalogRefusal(error);
  switch (code) {
    case 'name_taken':
      return {
        field: 'name',
        text:
          refusal?.existing?.active === false
            ? `${NAME_TAKEN[kind]} Ele está nos excluídos: use “Mostrar excluídos” e restaure.`
            : NAME_TAKEN[kind],
      };
    case 'problem_name_taken':
      return {
        field: 'general',
        text: `O problema “${refusal?.problemName ?? ''}” já existe no catálogo. Busque por ele em “Adicionar problema”.`,
      };
    case 'in_use':
      return {
        field: 'general',
        text:
          kind === 'group'
            ? 'Ainda há atividades nesta categoria interna. Mude a categoria delas antes de excluir.'
            : 'Ainda há atividades usando este formulário. Troque o formulário delas antes de excluir.',
      };
    case 'problem_last_of_activity':
      return {
        field: 'general',
        text: 'Este é o único problema de algumas atividades. Adicione outro problema a elas antes de excluir.',
      };
    case 'form_default':
      return { field: 'general', text: 'O Formulário padrão não pode ser excluído.' };
    case 'link_only_without_links':
      return {
        field: 'general',
        text:
          kind === 'form'
            ? 'Atividades “só link” usam este formulário: ele precisa de ao menos um campo de link.'
            : 'Uma atividade “só link” precisa de um formulário com ao menos um campo de link.',
      };
    case 'group_unavailable':
      return {
        field: 'general',
        text: 'A categoria interna escolhida foi excluída. Escolha outra.',
      };
    case 'form_unavailable':
      return { field: 'general', text: 'O formulário escolhido foi excluído. Escolha outro.' };
    case 'problem_unavailable':
      return {
        field: 'general',
        text: 'Algum problema da lista foi excluído do catálogo. Recarregue a página.',
      };
    case 'problems_required':
      return { field: 'general', text: 'A atividade precisa de ao menos um problema.' };
    case 'form_invalid':
      return { field: 'general', text: 'O formulário tem campos incompletos. Revise os avisos.' };
    case 'group_not_found':
    case 'problem_not_found':
    case 'form_not_found':
    case 'activity_not_found':
      return { field: 'general', text: NOT_FOUND[kind] };
    case 'admin_only':
      return { field: 'general', text: 'Só o Admin da equipe altera o catálogo.' };
    default:
      return { field: 'general', text: generalErrorMessage(error) };
  }
}
