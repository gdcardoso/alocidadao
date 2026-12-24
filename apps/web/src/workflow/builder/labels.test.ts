import { describe, expect, it } from 'vitest';
import { plural, rowName, stepPhrase, stepTitle, transitionTitle } from './labels';

describe('textos do montador', () => {
  it('stepPhrase não repete "Etapa" quando o nome já começa por ela', () => {
    expect(stepPhrase('Vistoria')).toBe('Etapa Vistoria');
    expect(stepPhrase('Etapa 4')).toBe('Etapa 4');
    expect(stepPhrase('  ')).toBe('Etapa sem nome');
    expect(stepPhrase('Etapalogia')).toBe('Etapa Etapalogia');
  });

  it('títulos de item sem nome e plural', () => {
    expect(stepTitle(' Triagem ')).toBe('Triagem');
    expect(transitionTitle('')).toBe('Transição sem rótulo');
    expect(plural(1, 'transição', 'transições')).toBe('1 transição');
    expect(plural(2, 'transição', 'transições')).toBe('2 transições');
  });

  it('rowName separa as partes por vírgula e acrescenta Corrigir', () => {
    expect(rowName(['Triagem', 'Análise · Obras'], false)).toBe('Triagem, Análise · Obras');
    expect(rowName(['Concluída', ''], true)).toBe('Concluída, Corrigir');
  });
});
