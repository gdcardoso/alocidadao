import type { StationInUse } from '@alocidadao/shared';

/** Uma linha do que impede desligar: quantidade e o que fazer. */
export interface InUseLine {
  key: keyof StationInUse;
  count: string;
  fix: string;
}

export function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

/**
 * O que ainda usa a secretaria nesta prefeitura, na ordem em que se resolve, só com o que é maior
 * que zero. Cada linha diz o que fazer, em texto (não só cor ou ícone).
 */
export function inUseLines(inUse: StationInUse): InUseLine[] {
  const lines: InUseLine[] = [];
  if (inUse.categories > 0) {
    lines.push({
      key: 'categories',
      count: plural(inUse.categories, 'categoria ativa', 'categorias ativas'),
      fix:
        inUse.categories === 1
          ? 'o admin da prefeitura muda a secretaria dela ou a desativa no painel, em Categorias'
          : 'o admin da prefeitura muda a secretaria delas ou as desativa no painel, em Categorias',
    });
  }
  if (inUse.teams > 0) {
    lines.push({
      key: 'teams',
      // Só as ativas: a equipe desativada não segura a secretaria (#23).
      count: plural(inUse.teams, 'equipe ativa', 'equipes ativas'),
      fix:
        inUse.teams === 1
          ? 'mova a equipe para outra secretaria ou desative-a no painel da prefeitura, em Equipes e agentes (pelo modo suporte)'
          : 'mova as equipes para outra secretaria ou desative-as no painel da prefeitura, em Equipes e agentes (pelo modo suporte)',
    });
  }
  if (inUse.managers > 0) {
    lines.push({
      key: 'managers',
      // Conta também os convidados que ainda não entraram.
      count: plural(inUse.managers, 'gestor', 'gestores'),
      fix: `o admin da prefeitura tira esta secretaria ${inUse.managers === 1 ? 'dele' : 'deles'} no painel, em Equipes e agentes › Gestores`,
    });
  }
  if (inUse.publishedWorkflows > 0) {
    lines.push({
      key: 'publishedWorkflows',
      count: plural(inUse.publishedWorkflows, 'workflow publicado', 'workflows publicados'),
      fix: 'publique uma versão sem esta secretaria nas etapas, na aba Workflows',
    });
  }
  return lines;
}
