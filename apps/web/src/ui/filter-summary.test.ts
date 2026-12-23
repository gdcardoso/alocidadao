import { NO_NEIGHBORHOOD } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { filterSummary, neighborhoodLabel } from './filter-summary';

describe('filterSummary', () => {
  it('joins the active values in order, starting with a capital letter', () => {
    expect(filterSummary(['com a equipe', null, 'Iluminação'])).toBe('Com a equipe · Iluminação');
  });

  it('says nothing without an active filter', () => {
    expect(filterSummary([null, false, undefined, ''])).toBeUndefined();
  });
});

describe('neighborhoodLabel', () => {
  it('names the no-neighborhood choice', () => {
    expect(neighborhoodLabel(NO_NEIGHBORHOOD)).toBe('Sem bairro');
    expect(neighborhoodLabel('Setor Central')).toBe('Setor Central');
  });
});
