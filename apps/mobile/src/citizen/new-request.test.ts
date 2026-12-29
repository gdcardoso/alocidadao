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
  type NewRequestDraft,
} from './new-request';

const GPS = { lat: -23.5505, lng: -46.6333 };

const category: CategoryOption = {
  id: '55555555-5555-4555-8555-555555555555',
  name: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  questions: [],
};

const draft = (overrides: Partial<NewRequestDraft> = {}): NewRequestDraft => ({
  photos: ['file:///a.jpg'],
  category,
  gps: GPS,
  location: GPS,
  address: 'Rua das Flores, 120 — Centro',
  description: '',
  answers: {},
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
      questions: [{ id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' }],
    };
    expect(missingForSubmit(draft({ category: withQuestion }))).toBe(
      'Para enviar: as respostas sobre o problema.',
    );
  });
});

describe('perguntas da abertura (#11)', () => {
  const pista = { id: '88888888-8888-4888-8888-888888888888', text: 'No meio da pista?' };
  const sinal = { id: '99999999-9999-4999-8999-999999999999', text: 'Tem sinalização?' };
  const withQuestions: CategoryOption = { ...category, questions: [pista, sinal] };

  it('canSubmit espera todas as perguntas respondidas; sem perguntas, nada muda', () => {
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

  it('buildCreateInput manda as respostas na ordem das perguntas e só quando há perguntas', () => {
    const ids = { clientActionId: '11111111-1111-4111-8111-111111111111' };
    const input = buildCreateInput(
      draft({
        category: withQuestions,
        // Resposta de uma pergunta que o tipo não tem mais fica de fora.
        answers: {
          [sinal.id]: false,
          'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa': true,
          [pista.id]: true,
        },
      }),
      new Date('2026-12-24T10:00:00.000Z'),
      ids,
    );
    expect(input.answers).toEqual([
      { questionId: pista.id, answer: true },
      { questionId: sinal.id, answer: false },
    ]);
    expect('answers' in buildCreateInput(draft(), new Date(), ids)).toBe(false);
  });

  it('checkAfterLocate: tipo mantido, tipo que sumiu e pergunta nova sem resposta', () => {
    const answered = draft({
      category: { ...withQuestions, questions: [pista] },
      answers: { [pista.id]: true },
    });
    // Mesmas perguntas: segue com o tipo como a prefeitura o descreve agora.
    const renamed = { ...withQuestions, name: 'Buraco', questions: [pista] };
    expect(checkAfterLocate(answered, [renamed])).toEqual({
      kind: 'ok',
      draft: { ...answered, category: renamed },
    });
    // Pergunta nova: o cidadão responde antes de enviar; a resposta que vale fica.
    expect(checkAfterLocate(answered, [withQuestions])).toEqual({
      kind: 'questions_changed',
      draft: { ...answered, category: withQuestions, answers: { [pista.id]: true } },
    });
    // Pergunta removida: a resposta dela sai e o envio segue.
    expect(checkAfterLocate(answered, [{ ...withQuestions, questions: [] }]).kind).toBe('ok');
    // A prefeitura não oferece o tipo.
    expect(checkAfterLocate(answered, [])).toEqual({
      kind: 'category_unavailable',
      draft: { ...answered, category: null, answers: {} },
    });
  });

  it('tipo guardado por um app antigo, sem questions, envia sem respostas', () => {
    const { questions: _questions, ...oldCategory } = category;
    const old = oldCategory as CategoryOption;
    expect(canSubmit(draft({ category: old }))).toBe(true);
    expect(
      'answers' in
        buildCreateInput(draft({ category: old }), new Date(), {
          clientActionId: '11111111-1111-4111-8111-111111111111',
        }),
    ).toBe(false);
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
