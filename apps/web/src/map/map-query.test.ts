import { NO_NEIGHBORHOOD } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  categoriesOf,
  DEFAULT_MAP_QUERY,
  activeSummaryKey,
  applySummaryClick,
  isSearchable,
  mergeMapPatch,
  mapOccurrencesKey,
  mapSubtitle,
  mapSubtitleShort,
  parseMapQuery,
  toSearchParams,
} from './map-query';

const categoryId = '3f2b8c1e-5a4d-4e6f-8a7b-9c0d1e2f3a4b';
const occurrenceId = '5a4d3f2b-8c1e-4e6f-8a7b-9c0d1e2f3a4b';

describe('map query', () => {
  it('map query round-trips through the url with defaults', () => {
    expect(parseMapQuery(new URLSearchParams())).toEqual(DEFAULT_MAP_QUERY);
    expect(DEFAULT_MAP_QUERY).toEqual({
      status: 'open_and_in_progress',
      categoryId: null,
      neighborhood: null,
      days: null,
      deadline: null,
      occurrenceId: null,
    });
    // Os valores padrão não aparecem na URL.
    expect(toSearchParams(DEFAULT_MAP_QUERY).toString()).toBe('');

    const state = {
      status: 'open',
      categoryId,
      neighborhood: null,
      days: 30,
      deadline: null,
      occurrenceId,
    } as const;
    const params = toSearchParams(state);
    expect(params.get('status')).toBe('abertas');
    expect(params.get('categoria')).toBe(categoryId);
    expect(params.get('periodo')).toBe('30');
    expect(params.get('ocorrencia')).toBe(occurrenceId);
    expect(parseMapQuery(params)).toEqual(state);

    const inProgress = { ...DEFAULT_MAP_QUERY, status: 'in_progress', days: 7 } as const;
    expect(parseMapQuery(toSearchParams(inProgress))).toEqual(inProgress);
    expect(toSearchParams({ ...DEFAULT_MAP_QUERY, days: 90 }).toString()).toBe('periodo=90');
  });

  it('parses and writes ?bairro', () => {
    const state = { ...DEFAULT_MAP_QUERY, neighborhood: 'Vila Nova' };
    expect(toSearchParams(state).get('bairro')).toBe('Vila Nova');
    expect(parseMapQuery(toSearchParams(state))).toEqual(state);
    const none = { ...DEFAULT_MAP_QUERY, neighborhood: NO_NEIGHBORHOOD };
    expect(toSearchParams(none).toString()).toBe('bairro=__none__');
    expect(parseMapQuery(new URLSearchParams('bairro=__none__'))).toEqual(none);
    expect(parseMapQuery(new URLSearchParams('bairro='))).toEqual(DEFAULT_MAP_QUERY);
    expect(parseMapQuery(new URLSearchParams(`bairro=${'a'.repeat(121)}`))).toEqual(
      DEFAULT_MAP_QUERY,
    );
  });

  it('map key includes the neighborhood', () => {
    expect(mapOccurrencesKey('t', DEFAULT_MAP_QUERY)).not.toEqual(
      mapOccurrencesKey('t', { ...DEFAULT_MAP_QUERY, neighborhood: 'Centro' }),
    );
  });

  it('ignores invalid values', () => {
    const params = new URLSearchParams('status=x&categoria=nope&periodo=15&ocorrencia=1');
    expect(parseMapQuery(params)).toEqual(DEFAULT_MAP_QUERY);
  });

  it('a linha curta do celular baixo tem só a contagem e o período', () => {
    expect(mapSubtitleShort(1480, null)).toBe('1.480 ocorrências, todo o período');
    expect(mapSubtitleShort(1, 7)).toBe('1 ocorrência, últimos 7 dias');
  });

  it('map subtitle pluralizes and handles all periods', () => {
    expect(mapSubtitle(148, DEFAULT_MAP_QUERY)).toBe(
      '148 ocorrências na triagem, em atendimento ou pendentes · todo o período',
    );
    expect(mapSubtitle(1, { ...DEFAULT_MAP_QUERY, status: 'open', days: 7 })).toBe(
      '1 ocorrência na triagem · últimos 7 dias',
    );
    expect(mapSubtitle(0, { ...DEFAULT_MAP_QUERY, status: 'in_progress', days: 90 })).toBe(
      '0 ocorrências em atendimento · últimos 90 dias',
    );
    expect(mapSubtitle(1, { ...DEFAULT_MAP_QUERY, days: null })).toBe(
      '1 ocorrência na triagem, em atendimento ou pendente · todo o período',
    );
    expect(mapSubtitle(1234, { ...DEFAULT_MAP_QUERY, days: null })).toBe(
      '1.234 ocorrências na triagem, em atendimento ou pendentes · todo o período',
    );
  });
});

describe('map helpers', () => {
  it('search accepts protocols and addresses with 3 letters', () => {
    expect(isSearchable('2026-1')).toBe(true);
    expect(isSearchable(' 2026-000123 ')).toBe(true);
    expect(isSearchable('ru')).toBe(false);
    // Só o número do protocolo, como se fala ao telefone.
    expect(isSearchable('7')).toBe(true);
    expect(isSearchable('000007')).toBe(true);
    expect(isSearchable('0')).toBe(false);
    expect(isSearchable('rua')).toBe(true);
  });

  it('category options are unique and sorted by name', () => {
    expect(
      categoriesOf([
        { categoryId: 'b', categoryName: 'Iluminação' },
        { categoryId: 'a', categoryName: 'Buraco na via' },
        { categoryId: 'b', categoryName: 'Iluminação' },
      ]),
    ).toEqual([
      { id: 'a', name: 'Buraco na via' },
      { id: 'b', name: 'Iluminação' },
    ]);
  });

  it('parses and writes ?prazo', () => {
    for (const [param, deadline] of [
      ['no-prazo', 'on_time'],
      ['vencendo', 'due_soon'],
      ['atrasadas', 'overdue'],
    ] as const) {
      const state = { ...DEFAULT_MAP_QUERY, status: 'in_progress', deadline } as const;
      expect(toSearchParams(state).get('prazo')).toBe(param);
      expect(parseMapQuery(toSearchParams(state))).toEqual(state);
    }
    expect(parseMapQuery(new URLSearchParams('prazo=xyz')).deadline).toBeNull();
  });

  it('map key includes the deadline', () => {
    expect(mapOccurrencesKey('t', { ...DEFAULT_MAP_QUERY, deadline: 'overdue' })).not.toEqual(
      mapOccurrencesKey('t', DEFAULT_MAP_QUERY),
    );
  });

  it('deadline and status combine freely (the triage has a deadline too)', () => {
    const open = { ...DEFAULT_MAP_QUERY, status: 'open' } as const;
    expect(mergeMapPatch(open, { deadline: 'due_soon' })).toMatchObject({
      status: 'open',
      deadline: 'due_soon',
    });
    const late = { ...DEFAULT_MAP_QUERY, status: 'in_progress', deadline: 'overdue' } as const;
    expect(mergeMapPatch(late, { status: 'open' })).toMatchObject({
      status: 'open',
      deadline: 'overdue',
    });
  });

  it('the utility pending filter has its own URL and drops the deadline, which it never has (#14)', () => {
    const state = { ...DEFAULT_MAP_QUERY, status: 'pending_utility' } as const;
    expect(toSearchParams(state).get('status')).toBe('pendentes-concessionaria');
    expect(parseMapQuery(new URLSearchParams('status=pendentes-concessionaria')).status).toBe(
      'pending_utility',
    );
    const late = { ...DEFAULT_MAP_QUERY, deadline: 'overdue' } as const;
    expect(mergeMapPatch(late, { status: 'pending_utility' })).toMatchObject({
      status: 'pending_utility',
      deadline: null,
    });
    expect(mergeMapPatch(state, { deadline: 'overdue' })).toMatchObject({
      status: 'open_and_in_progress',
      deadline: 'overdue',
    });
    expect(mapSubtitle(2, state)).toBe(
      '2 ocorrências pendentes da concessionária · todo o período',
    );
    // Link com os dois: vale o prazo.
    expect(
      parseMapQuery(new URLSearchParams('status=pendentes-concessionaria&prazo=atrasadas')),
    ).toMatchObject({ status: 'open_and_in_progress', deadline: 'overdue' });
    // Com prazo, o subtítulo não promete pendentes.
    expect(mapSubtitle(3, { ...DEFAULT_MAP_QUERY, deadline: 'overdue' })).toBe(
      '3 ocorrências na triagem e em atendimento · todo o período',
    );
  });

  it('applySummaryClick follows the click rules and the second click resets', () => {
    const base = { ...DEFAULT_MAP_QUERY, categoryId };
    const triage = applySummaryClick(base, 'triage');
    expect(triage).toMatchObject({ status: 'open', deadline: null, categoryId });
    expect(activeSummaryKey(triage)).toBe('triage');
    expect(applySummaryClick(triage, 'triage')).toEqual(base);

    const progress = applySummaryClick(triage, 'inProgress');
    expect(progress).toMatchObject({ status: 'in_progress', deadline: null });
    expect(applySummaryClick(progress, 'inProgress')).toEqual(base);

    const soon = applySummaryClick(progress, 'dueSoon');
    // Vencendo e atrasadas contam triagem e atendimento: o status volta ao padrão.
    expect(soon).toMatchObject({ status: 'open_and_in_progress', deadline: 'due_soon' });
    expect(activeSummaryKey(soon)).toBe('dueSoon');
    expect(applySummaryClick(soon, 'dueSoon')).toEqual(base);

    const overdue = applySummaryClick(soon, 'overdue');
    expect(overdue).toMatchObject({ status: 'open_and_in_progress', deadline: 'overdue' });
    expect(applySummaryClick(overdue, 'overdue')).toEqual(base);
    expect(activeSummaryKey(base)).toBeNull();
  });
});
