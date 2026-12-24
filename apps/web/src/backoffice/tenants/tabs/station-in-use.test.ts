import { describe, expect, it } from 'vitest';
import { inUseLines } from './station-in-use';

describe('inUseLines', () => {
  it('com um item só, o texto fica no singular', () => {
    const lines = inUseLines({ categories: 1, teams: 1, managers: 1, publishedWorkflows: 1 });
    expect(lines.map((line) => `${line.count}: ${line.fix}`)).toEqual([
      '1 categoria ativa: o admin da prefeitura muda a secretaria dela ou a desativa no painel, em Categorias',
      '1 equipe ativa: mova a equipe para outra secretaria ou desative-a no painel da prefeitura, em Equipes e agentes (pelo modo suporte)',
      '1 gestor: o admin da prefeitura tira esta secretaria dele no painel, em Equipes e agentes › Gestores',
      '1 workflow publicado: publique uma versão sem esta secretaria nas etapas, na aba Workflows',
    ]);
  });

  it('com mais de uma equipe, o texto vai para o plural', () => {
    const [line] = inUseLines({ categories: 0, teams: 3, managers: 0, publishedWorkflows: 0 });
    expect(`${line!.count}: ${line!.fix}`).toBe(
      '3 equipes ativas: mova as equipes para outra secretaria ou desative-as no painel da prefeitura, em Equipes e agentes (pelo modo suporte)',
    );
  });

  it('só traz o que é maior que zero', () => {
    expect(
      inUseLines({ categories: 0, teams: 0, managers: 2, publishedWorkflows: 0 }),
    ).toHaveLength(1);
  });
});
