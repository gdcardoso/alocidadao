import { describe, expect, it } from 'vitest';
import { inUseLines } from './station-in-use';

describe('inUseLines', () => {
  it('com um item só, o texto fica no singular', () => {
    const lines = inUseLines({ categories: 1, teams: 1, managers: 1, publishedWorkflows: 1 });
    expect(lines.map((line) => `${line.count}: ${line.fix}`)).toEqual([
      '1 categoria ativa: o admin da prefeitura muda a secretaria dela ou a desativa no painel, em Categorias',
      '1 equipe: equipes ainda não mudam de secretaria nem saem do sistema; enquanto existirem, a secretaria fica ligada',
      '1 gestor: o admin da prefeitura tira esta secretaria dele no painel, em Equipes e agentes › Gestores',
      '1 workflow publicado: publique uma versão sem esta secretaria nas etapas, na aba Workflows',
    ]);
  });

  it('só traz o que é maior que zero', () => {
    expect(
      inUseLines({ categories: 0, teams: 0, managers: 2, publishedWorkflows: 0 }),
    ).toHaveLength(1);
  });
});
