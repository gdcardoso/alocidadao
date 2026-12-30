import {
  MAX_LOCATION_ADJUST_M,
  distanceMeters,
  type CategoryOption,
  type LocateResponse,
  type SimilarOccurrence,
} from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import {
  buildCreateInput,
  canSubmit,
  categoryAfterLocate,
  checkAfterLocate,
  closestSimilar,
  decideFlow,
  formatAddress,
  formatCoordinates,
  limitAdjust,
  missingForSubmit,
  notServedTexts,
  reportCountLabel,
  draftPlaceText,
  similarBadgeStatus,
  similarDistanceLabel,
  sendMode,
  chooseCategory,
  hasDraftData,
  isLinkOnly,
  locationPillText,
  type NewRequestDraft,
} from './new-request';
import { POTHOLE_PROBLEM, categoryOption, yesNoForm } from './test-category';

const GPS = { lat: -23.5505, lng: -46.6333 };

const category = categoryOption();

const draft = (overrides: Partial<NewRequestDraft> = {}): NewRequestDraft => ({
  photos: ['file:///a.jpg'],
  category,
  gps: GPS,
  location: GPS,
  address: 'Rua das Flores, 120 — Centro',
  description: '',
  problemId: POTHOLE_PROBLEM.id,
  answers: {},
  anonymous: false,
  ...overrides,
});

const served: LocateResponse = {
  status: 'served',
  tenant: {
    id: '77777777-7777-4777-8777-777777777777',
    displayName: 'Prefeitura Demo',
    city: 'São Paulo',
    state: 'SP',
    centralPhone: null,
  },
  categories: [category],
};

const similar = (distanceM: number): SimilarOccurrence => ({
  occurrenceId: '66666666-6666-4666-8666-666666666666',
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  distanceM,
  reportCount: 6,
  status: 'in_progress',
});

describe('limitAdjust', () => {
  it('limitAdjust keeps points within 200 m and clamps farther ones', () => {
    const near = { lat: GPS.lat + 0.001, lng: GPS.lng };
    expect(distanceMeters(GPS, near)).toBeLessThan(MAX_LOCATION_ADJUST_M);
    expect(limitAdjust(GPS, near)).toEqual(near);

    for (const far of [
      { lat: GPS.lat + 0.01, lng: GPS.lng + 0.01 },
      { lat: GPS.lat - 0.004, lng: GPS.lng },
      { lat: GPS.lat, lng: GPS.lng + 0.5 },
    ]) {
      const clamped = limitAdjust(GPS, far);
      const d = distanceMeters(GPS, clamped);
      expect(d).toBeGreaterThanOrEqual(MAX_LOCATION_ADJUST_M - 1);
      expect(d).toBeLessThanOrEqual(MAX_LOCATION_ADJUST_M);
      // Mesma direção: o ponto limitado fica na reta entre o GPS e o candidato.
      const viaClamped = distanceMeters(GPS, clamped) + distanceMeters(clamped, far);
      expect(viaClamped - distanceMeters(GPS, far)).toBeLessThan(1);
    }
  });
});

describe('decideFlow', () => {
  it('decideFlow chooses not_served, pick_similar, submit and queue', () => {
    expect(decideFlow(false, null, [])).toBe('queue');
    expect(decideFlow(false, served, [similar(10)])).toBe('queue');
    expect(decideFlow(true, null, [])).toBe('queue');
    expect(decideFlow(true, { status: 'not_served', municipality: null }, [])).toBe('not_served');
    expect(decideFlow(true, served, [similar(12)])).toBe('pick_similar');
    expect(decideFlow(true, served, [])).toBe('submit');
  });

  it('queue-only items sent while online are not marked offline and sync right away', () => {
    expect(sendMode('submit', true)).toEqual({ online: true, sendNow: true, syncAfter: false });
    // Sem resposta do locate, mas com rede: vai para a fila e a fila sai logo em seguida.
    expect(sendMode('queue', true)).toEqual({ online: true, sendNow: false, syncAfter: true });
    expect(sendMode('queue', false)).toEqual({ online: false, sendNow: false, syncAfter: false });
  });

  it('closestSimilar picks the nearest occurrence', () => {
    expect(closestSimilar([])).toBeNull();
    expect(closestSimilar([similar(30), similar(8), similar(14)])?.distanceM).toBe(8);
  });
});

describe('canSubmit', () => {
  it('canSubmit needs a photo and a category', () => {
    expect(canSubmit(draft())).toBe(true);
    expect(canSubmit(draft({ photos: [] }))).toBe(false);
    expect(canSubmit(draft({ category: null }))).toBe(false);
    expect(canSubmit(draft({ gps: null, location: null }))).toBe(false);
  });
});

describe('missingForSubmit (audit A3)', () => {
  it('diz o que falta para o envio ficar ativo', () => {
    expect(missingForSubmit(draft())).toBeNull();
    expect(missingForSubmit(draft({ photos: [] }))).toBe('Para enviar: uma foto.');
    expect(missingForSubmit(draft({ photos: [], category: null }))).toBe(
      'Para enviar: uma foto e o tipo de solicitação.',
    );
    expect(missingForSubmit(draft({ photos: [], category: null, gps: null, location: null }))).toBe(
      'Para enviar: uma foto, a localização e o tipo de solicitação.',
    );
    const withQuestion: CategoryOption = {
      ...category,
      form: yesNoForm([{ id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' }]),
    };
    expect(missingForSubmit(draft({ category: withQuestion }))).toBe(
      'Para enviar: os campos do formulário.',
    );
    expect(missingForSubmit(draft({ problemId: undefined }))).toBe('Para enviar: o problema.');
    expect(missingForSubmit(draft({ problemId: 'other' }))).toBe('Para enviar: a observação.');
  });
});

describe('abertura com o formulário da atividade', () => {
  const pista = { id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' };
  const sinal = { id: '99999999-9999-4999-8999-999999999999', text: 'Tem sinalização?' };
  const withQuestions: CategoryOption = { ...category, form: yesNoForm([pista, sinal]) };
  const ids = { clientActionId: '11111111-1111-4111-8111-111111111111' };

  it('canSubmit espera os campos obrigatórios; sem campos, nada muda', () => {
    expect(canSubmit(draft())).toBe(true);
    expect(canSubmit(draft({ category: withQuestions }))).toBe(false);
    expect(canSubmit(draft({ category: withQuestions, answers: { [pista.id]: true } }))).toBe(
      false,
    );
    expect(
      canSubmit(
        draft({ category: withQuestions, answers: { [pista.id]: true, [sinal.id]: false } }),
      ),
    ).toBe(true);
  });

  it('o problema é obrigatório; "Outro" exige a observação (RF-19)', () => {
    expect(canSubmit(draft({ problemId: undefined }))).toBe(false);
    expect(canSubmit(draft({ problemId: 'other' }))).toBe(false);
    expect(canSubmit(draft({ problemId: 'other', description: 'Bueiro sem tampa' }))).toBe(true);
    // "Outro" desligado na atividade.
    expect(
      canSubmit(
        draft({
          category: { ...category, allowOther: false },
          problemId: 'other',
          description: 'x',
        }),
      ),
    ).toBe(false);
  });

  it('as fotos seguem o formulário: 0 a 3, obrigatória, opcional ou oculta', () => {
    const optional = {
      ...category,
      form: { ...category.form, photos: { mode: 'optional' as const, min: 0, max: 3 } },
    };
    const hidden = {
      ...category,
      form: { ...category.form, photos: { mode: 'hidden' as const, min: 0, max: 0 } },
    };
    expect(canSubmit(draft({ category: optional, photos: [] }))).toBe(true);
    expect(canSubmit(draft({ category: hidden, photos: [] }))).toBe(true);
    expect(canSubmit(draft({ category: hidden }))).toBe(false);
    expect(missingForSubmit(draft({ category: hidden }))).toBe(
      'Para enviar: remover fotos a mais.',
    );
    const four = ['a', 'b', 'c', 'd'].map((n) => `file:///${n}.jpg`);
    expect(canSubmit(draft({ photos: four }))).toBe(false);
  });

  it('anonimato só quando o formulário permite', () => {
    expect(canSubmit(draft({ anonymous: true }))).toBe(false);
    const allowed = { ...category, form: { ...category.form, allowAnonymous: true } };
    expect(canSubmit(draft({ category: allowed, anonymous: true }))).toBe(true);
    expect(
      buildCreateInput(draft({ category: allowed, anonymous: true }), new Date(), ids),
    ).toMatchObject({
      anonymous: true,
    });
    expect(buildCreateInput(draft(), new Date(), ids)).not.toHaveProperty('anonymous');
  });

  it('a observação escondida pelo formulário não vai, a não ser com "Outro"', () => {
    const noNote = {
      ...category,
      form: { ...category.form, description: { mode: 'hidden' as const } },
    };
    const typed = draft({ category: noNote, description: 'texto de antes' });
    expect(canSubmit(typed)).toBe(true);
    expect(buildCreateInput(typed, new Date(), ids)).not.toHaveProperty('description');
    expect(buildCreateInput({ ...typed, problemId: 'other' }, new Date(), ids).description).toBe(
      'texto de antes',
    );
  });

  it('chooseCategory marca a opção única e mantém o que ainda vale', () => {
    const single = { ...withQuestions, id: 'c-single', allowOther: false };
    const next = chooseCategory(draft({ problemId: undefined, category: null }), single);
    expect(next.problemId).toBe(POTHOLE_PROBLEM.id);
    // Com "Outro" ligado há duas opções: nada vem marcado.
    expect(
      chooseCategory(draft({ problemId: undefined, category: null }), category).problemId,
    ).toBeUndefined();
    // Problema de outro tipo sai; resposta de campo que o tipo não tem também.
    const other = { ...category, id: 'c-2', problems: [{ id: 'p-2', name: 'Outro problema' }] };
    const moved = chooseCategory(
      draft({ category: withQuestions, answers: { [pista.id]: true } }),
      other,
    );
    expect(moved.problemId).toBeUndefined();
    expect(moved.answers).toEqual({});
    // O anonimato sai quando o novo tipo não permite.
    expect(chooseCategory(draft({ anonymous: true }), category).anonymous).toBe(false);
  });

  it('buildCreateInput manda o problema e as respostas pelo id do campo', () => {
    const input = buildCreateInput(
      draft({
        category: withQuestions,
        // Resposta de um campo que o tipo não tem mais fica de fora.
        answers: {
          [sinal.id]: false,
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': true,
          [pista.id]: true,
        },
      }),
      new Date('2026-12-24T10:00:00.000Z'),
      ids,
    );
    expect(input.problemId).toBe(POTHOLE_PROBLEM.id);
    expect(input.answers).toEqual({ [pista.id]: true, [sinal.id]: false });
    expect('answers' in buildCreateInput(draft(), new Date(), ids)).toBe(false);
  });

  it('checkAfterLocate: tipo mantido, tipo que sumiu e formulário mudado (form_changed)', () => {
    const answered = draft({
      category: { ...withQuestions, form: yesNoForm([pista]) },
      answers: { [pista.id]: true },
    });
    // Mesmo formulário: segue com o tipo como a prefeitura o descreve agora.
    const renamed = { ...withQuestions, name: 'Buraco', form: yesNoForm([pista]) };
    expect(checkAfterLocate(answered, [renamed])).toEqual({
      kind: 'ok',
      draft: { ...answered, category: renamed },
    });
    // Campo novo obrigatório: o cidadão preenche antes de enviar; a resposta que vale fica.
    expect(checkAfterLocate(answered, [withQuestions])).toEqual({
      kind: 'form_changed',
      draft: { ...answered, category: withQuestions, answers: { [pista.id]: true } },
    });
    // Campo removido: a resposta dele sai e o envio segue.
    expect(checkAfterLocate(answered, [{ ...withQuestions, form: yesNoForm([]) }]).kind).toBe('ok');
    // O problema saiu da atividade.
    expect(checkAfterLocate(answered, [{ ...renamed, problems: [] }]).kind).toBe('form_changed');
    // A prefeitura não oferece o tipo, ou ele virou "só link".
    expect(checkAfterLocate(answered, [])).toEqual({
      kind: 'category_unavailable',
      draft: { ...answered, category: null, problemId: undefined, answers: {} },
    });
    expect(checkAfterLocate(answered, [{ ...renamed, mode: 'link_only' }]).kind).toBe(
      'category_unavailable',
    );
  });

  it('atividade "só link" não abre solicitação', () => {
    const linkOnly = { ...category, mode: 'link_only' as const };
    expect(isLinkOnly(linkOnly)).toBe(true);
    expect(canSubmit(draft({ category: linkOnly }))).toBe(false);
  });
});

describe('buildCreateInput', () => {
  it('builds the queue payload without photos and connection', () => {
    const now = new Date('2026-10-23T10:00:00.000Z');
    const input = buildCreateInput(draft({ description: '  Muito fundo  ' }), now, {
      clientActionId: 'uuid-1',
    });
    expect(input).toEqual({
      clientActionId: 'uuid-1',
      categoryId: category.id,
      occurredAt: '2026-10-23T10:00:00.000Z',
      gpsLocation: GPS,
      location: GPS,
      address: 'Rua das Flores, 120 — Centro',
      description: 'Muito fundo',
      problemId: POTHOLE_PROBLEM.id,
      display: { categoryName: 'Buraco na via', icon: 'construction', iconGroup: 'infrastructure' },
    });
  });

  it('leaves out the empty note, the missing address and adds the occurrence', () => {
    const input = buildCreateInput(
      draft({ address: null, description: '   ' }),
      new Date('2026-10-23T10:00:00.000Z'),
      { clientActionId: 'uuid-1', occurrenceId: 'occ-1' },
    );
    expect(input).not.toHaveProperty('address');
    expect(input).not.toHaveProperty('description');
    expect(input.occurrenceId).toBe('occ-1');
  });
});

describe('texts', () => {
  it('formats the address and falls back to coordinates', () => {
    expect(
      formatAddress({ street: 'Rua das Flores', streetNumber: '120', district: 'Centro' }),
    ).toBe('Rua das Flores, 120 — Centro');
    expect(formatAddress({ street: 'Rua das Flores', streetNumber: null, district: null })).toBe(
      'Rua das Flores',
    );
    expect(formatAddress({ street: null, streetNumber: null, district: 'Centro' })).toBe('Centro');
    expect(formatAddress({ street: null, streetNumber: null, district: null })).toBeNull();
    // Geocodificador da Apple em Goiânia: a quadra vem como rua e como bairro.
    expect(formatAddress({ street: 'QD 108', streetNumber: 'LT 22', district: 'QD 108' })).toBe(
      'QD 108, LT 22',
    );
    expect(formatCoordinates({ lat: -23.5505, lng: -46.6333 })).toBe('-23.55050, -46.63330');
    expect(draftPlaceText('Rua das Flores, 120', false)).toBe('Rua das Flores, 120');
    expect(draftPlaceText(null, false)).toBe('Buscando o endereço…');
    expect(draftPlaceText(null, true)).toBe('Endereço não encontrado. Confira o ponto no mapa.');
  });

  it('builds the 5c texts with and without the city', () => {
    expect(notServedTexts({ name: 'Campinas', state: 'SP' })).toEqual({
      title: 'Campinas ainda não usa o Alô Cidadão',
      body: 'Pela sua localização, você está em Campinas — SP. A prefeitura daqui ainda não aderiu ao sistema, então não é possível registrar solicitações por aqui.',
      contact:
        'Procure a central de atendimento da Prefeitura de Campinas. Em muitas cidades, o número é 156.',
    });
    expect(notServedTexts(null).title).toBe('Sua cidade ainda não usa o Alô Cidadão');
    expect(notServedTexts(null).body).not.toContain('você está em');
  });

  it('counts the reports', () => {
    expect(reportCountLabel(6)).toBe('6 pessoas pediram');
    expect(reportCountLabel(1)).toBe('1 pessoa pediu');
    expect(similarDistanceLabel(0)).toBe('Bem perto de você');
    expect(similarDistanceLabel(14.4)).toBe('Bem perto de você');
    expect(similarDistanceLabel(15)).toBe('A 15 m de você');
    expect(similarDistanceLabel(1240)).toBe('A 1,2 km de você');
  });

  it('the similar badge shows the status whoever joins will see (#14)', () => {
    expect(similarBadgeStatus('triage')).toBe('open');
    expect(similarBadgeStatus('in_progress')).toBe('in_progress');
    expect(similarBadgeStatus('pending_utility')).toBe('pending_utility');
  });
});

describe('categoryAfterLocate', () => {
  const lighting: CategoryOption = { ...category, id: 'c-light', name: 'Iluminação' };
  const hole = category;

  it('keeps the chosen type when the located city offers it', () => {
    expect(categoryAfterLocate(hole, [lighting, { ...hole, name: 'Buraco' }])).toEqual({
      ...hole,
      name: 'Buraco',
    });
  });

  it('clears the choice when the located city does not offer it', () => {
    expect(categoryAfterLocate(hole, [lighting])).toBeNull();
  });
});

describe('Nova pela atividade (#48)', () => {
  const pista = { id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' };
  const withQuestion: CategoryOption = { ...category, form: yesNoForm([pista]) };
  // Atividade sem "Outro": o problema único já vem marcado pelo chooseCategory.
  const single: CategoryOption = { ...category, id: 'c-single', allowOther: false };
  const empty = draft({ photos: [], category: null, problemId: undefined });

  describe('hasDraftData (RF-12)', () => {
    it('não conta a atividade escolhida sozinha', () => {
      expect(hasDraftData(empty)).toBe(false);
      expect(hasDraftData(chooseCategory(empty, category))).toBe(false);
    });

    it('não conta o problema que já vem marcado com uma opção só', () => {
      const chosen = chooseCategory(empty, single);
      expect(chosen.problemId).toBe(POTHOLE_PROBLEM.id);
      expect(hasDraftData(chosen)).toBe(false);
    });

    it('conta foto, observação com texto e resposta do formulário', () => {
      expect(hasDraftData({ ...empty, photos: ['file:///a.jpg'] })).toBe(true);
      expect(hasDraftData({ ...empty, description: 'Buraco fundo' })).toBe(true);
      expect(
        hasDraftData({ ...empty, category: withQuestion, answers: { [pista.id]: true } }),
      ).toBe(true);
      // "Não" também é resposta.
      expect(
        hasDraftData({ ...empty, category: withQuestion, answers: { [pista.id]: false } }),
      ).toBe(true);
    });

    it('conta o ponto ajustado no mapa e o anonimato marcado', () => {
      const moved = { lat: GPS.lat + 0.001, lng: GPS.lng };
      expect(hasDraftData({ ...empty, location: moved })).toBe(true);
      expect(hasDraftData({ ...empty, anonymous: true })).toBe(true);
    });

    it('não conta o ponto lido do GPS nem a falta de localização', () => {
      // O mesmo ponto em outro objeto (por exemplo, depois de voltar do mapa sem mover).
      expect(hasDraftData({ ...empty, location: { ...GPS } })).toBe(false);
      expect(hasDraftData({ ...empty, gps: null, location: null })).toBe(false);
    });

    it('não conta observação nem resposta de texto só com espaços', () => {
      expect(hasDraftData({ ...empty, description: '   ' })).toBe(false);
      expect(hasDraftData({ ...empty, answers: { campo: '  ' } })).toBe(false);
    });
  });

  describe('chooseCategory ao trocar de atividade (RF-11)', () => {
    const filled = draft({
      photos: ['file:///a.jpg', 'file:///b.jpg'],
      description: 'Perto da escola',
      category: withQuestion,
      answers: { [pista.id]: true },
    });
    const other: CategoryOption = {
      ...category,
      id: 'c-2',
      problems: [{ id: 'p-2', name: 'Poste apagado' }],
      form: { ...yesNoForm([]), allowAnonymous: false },
    };

    it('mantém as fotos, o local, o endereço e a observação', () => {
      const moved = chooseCategory(filled, other);
      expect(moved.category).toBe(other);
      expect(moved.photos).toEqual(filled.photos);
      expect(moved.gps).toEqual(filled.gps);
      expect(moved.location).toEqual(filled.location);
      expect(moved.address).toBe(filled.address);
      expect(moved.description).toBe('Perto da escola');
      expect(hasDraftData(moved)).toBe(true);
    });

    it('tira o problema e as respostas que a nova atividade não tem, e o anonimato não permitido', () => {
      const moved = chooseCategory({ ...filled, anonymous: true }, other);
      expect(moved.problemId).toBeUndefined();
      expect(moved.answers).toEqual({});
      expect(moved.anonymous).toBe(false);
    });

    it('voltar para a mesma atividade mantém o problema e as respostas', () => {
      const again = chooseCategory(filled, withQuestion);
      expect(again.problemId).toBe(POTHOLE_PROBLEM.id);
      expect(again.answers).toEqual({ [pista.id]: true });
    });
  });

  describe('missingForSubmit com a atividade já escolhida', () => {
    it('pede a foto sem citar o tipo de solicitação', () => {
      expect(missingForSubmit(draft({ photos: [] }))).toBe('Para enviar: uma foto.');
    });

    it('pede o problema e a localização quando faltam', () => {
      expect(missingForSubmit(draft({ problemId: undefined }))).toBe('Para enviar: o problema.');
      expect(missingForSubmit(draft({ gps: null, location: null }))).toBe(
        'Para enviar: a localização.',
      );
      expect(missingForSubmit(draft({ photos: [], problemId: undefined }))).toBe(
        'Para enviar: uma foto e o problema.',
      );
    });
  });
});

describe('pílula do local da Nova', () => {
  const point = { lat: -23.5, lng: -46.6 };

  it('enquanto o GPS busca, diz que está buscando', () => {
    expect(locationPillText('locating', { location: null, address: null }, null)).toBe(
      'Buscando sua localização…',
    );
  });

  it('sem GPS (ou sem ponto), diz o que fazer', () => {
    const unavailable =
      'Não encontramos sua localização. Ligue a localização do aparelho ou vá para céu aberto.';
    expect(locationPillText('unavailable', { location: point, address: 'Rua A' }, point)).toBe(
      unavailable,
    );
    expect(locationPillText('ready', { location: null, address: null }, null)).toBe(unavailable);
  });

  it('com o ponto, mostra o endereço, a busca dele ou o aviso de conferir no mapa', () => {
    expect(locationPillText('ready', { location: point, address: 'Rua A, 10' }, point)).toBe(
      'Rua A, 10',
    );
    expect(locationPillText('ready', { location: point, address: null }, null)).toBe(
      'Buscando o endereço…',
    );
    expect(locationPillText('ready', { location: point, address: null }, point)).toBe(
      'Endereço não encontrado. Confira o ponto no mapa.',
    );
    // A busca que terminou era de outro ponto (o cidadão ajustou no mapa): ainda busca.
    expect(locationPillText('ready', { location: point, address: null }, { ...point })).toBe(
      'Buscando o endereço…',
    );
  });
});
