import type { RequestDetail } from '@alocidadao/shared';
import { describe, expect, it, vi } from 'vitest';

// O lucide-react-native puxa o react-native, que não roda no Node: cada ícone vira o próprio nome.
vi.mock('lucide-react-native', () => {
  const names = [
    'Ban',
    'Building2',
    'Calendar',
    'CircleAlert',
    'CircleCheck',
    'CirclePause',
    'CircleHelp',
    'CircleX',
    'HardHat',
    'Hourglass',
    'MapPin',
    'MessageSquare',
  ];
  return Object.fromEntries(names.map((name) => [name, name]));
});

const { ApiError, ApiTimeoutError } = await import('@alocidadao/api-client');
const { actionFailure, parseGalleryPhotos, toDetailModel, toGalleryPhotos } =
  await import('./detail-view');
const { NetworkError, UploadRejectedError } = await import('../offline/outbox');

// 2026-10-23 11:00 em São Paulo (UTC−3).
const NOW = new Date('2026-10-23T14:00:00.000Z');
const OPENED = '2026-10-20T11:12:00.000Z'; // 20 out, 08:12
const ASSIGNED = '2026-10-21T17:30:00.000Z'; // 21 out, 14:30
const PUBLISHED = '2026-10-22T18:40:00.000Z'; // 22 out, 15:40

const photo = (n: number, takenAt = OPENED) => ({
  url: `https://fotos/${n}.jpg`,
  takenAt,
  purpose: 'report' as const,
});

const detail = (over: Partial<RequestDetail> = {}): RequestDetail => ({
  id: '7d0c6a3e-8f43-4c1e-9a55-2b4f0f6d1a10',
  protocol: '2026-000123',
  status: 'open',
  statusChangedAt: OPENED,
  createdAt: OPENED,
  categoryName: 'Buraco na via',
  icon: 'construction',
  iconGroup: 'infrastructure',
  address: 'Rua das Flores, 120 — Centro',
  description: 'Buraco grande perto da faixa de pedestres',
  location: { lat: -23.5505, lng: -46.6333 },
  photos: [photo(1), photo(2)],
  team: null,
  completion: null,
  rejection: null,
  answers: null,
  timeline: [{ status: 'open', at: OPENED }],
  ...over,
});

describe('toDetailModel', () => {
  it('just created open request confirms the send and offers one way out', () => {
    const model = toDetailModel(detail(), NOW, { justCreated: true });
    expect(model.notice).toEqual({
      tone: 'done',
      icon: 'CircleCheck',
      title: 'Pronto! Sua solicitação foi enviada',
      text: 'A prefeitura já recebeu seu pedido. Acompanhe o andamento por esta tela: você recebe um aviso a cada mudança.',
    });
    expect(model.footer).toBe('created');
    expect(model.canCancel).toBe(true);
  });

  it('just created flag is ignored once the request left open', () => {
    const model = toDetailModel(detail({ status: 'cancelled' }), NOW, { justCreated: true });
    expect(model.footer).toBeNull();
    expect(model.canCancel).toBe(false);
    expect(model.notice.title).toBe('Cancelada');
  });

  it('open request shows elapsed notice, no footer, cancel allowed and the open step current', () => {
    const model = toDetailModel(detail(), NOW);
    expect(model.title).toBe('Buraco na via');
    expect(model.subtitle).toBe('Protocolo 2026-000123');
    expect(model.notice).toEqual({
      tone: 'open',
      icon: 'Hourglass',
      title: 'Aberta há 3 dias',
      text: 'Aguardando a prefeitura analisar e encaminhar para uma equipe. Você recebe um aviso a cada mudança.',
    });
    expect(model.before).toHaveLength(2);
    expect(model.after).toBeNull();
    expect(model.report).toBeNull();
    expect(model.footer).toBeNull();
    expect(model.canCancel).toBe(true);
    expect(model.facts).toEqual([
      { icon: 'MapPin', label: 'Local', value: 'Rua das Flores, 120 — Centro' },
      {
        icon: 'MessageSquare',
        label: 'Sua observação',
        value: 'Buraco grande perto da faixa de pedestres',
      },
      { icon: 'Calendar', label: 'Aberta em', value: '20 out 2026, 08:12' },
    ]);
    expect(model.steps).toEqual([
      { title: 'Aberta', detail: '20 out, 08:12 · há 3 dias', state: 'current' },
      { title: 'Em atendimento', detail: 'Encaminhamento para uma equipe', state: 'future' },
      { title: 'Conclusão pela equipe', detail: 'Execução do serviço', state: 'future' },
      { title: 'Sua confirmação', detail: 'Depois da conclusão', state: 'future' },
    ]);
  });

  it('as respostas da abertura entram em "Sua solicitação", depois da observação', () => {
    const model = toDetailModel(
      detail({
        answers: [
          {
            questionId: '88888888-8888-4888-8888-888888888888',
            text: 'No meio da pista?',
            answer: true,
          },
          {
            questionId: '99999999-9999-4999-8999-999999999999',
            text: 'Já causou acidente?',
            answer: false,
          },
        ],
      }),
      NOW,
    );
    expect(model.facts.map(({ label, value }) => [label, value])).toEqual([
      ['Local', 'Rua das Flores, 120 — Centro'],
      ['Sua observação', 'Buraco grande perto da faixa de pedestres'],
      ['No meio da pista?', 'Sim'],
      ['Já causou acidente?', 'Não'],
      ['Aberta em', '20 out 2026, 08:12'],
    ]);
    expect(model.facts[2]!.icon).toBe('CircleHelp');
  });

  it('reopened request dates the open step from the reopening', () => {
    const reopenedAt = '2026-10-22T13:00:00.000Z'; // 22 out, 10:00
    const model = toDetailModel(
      detail({
        statusChangedAt: reopenedAt,
        // Sem o evento da abertura (solicitação antiga): conta a volta a `open`.
        timeline: [
          { status: 'awaiting_confirmation', at: ASSIGNED },
          { status: 'open', at: reopenedAt },
        ],
      }),
      NOW,
    );
    expect(model.notice.title).toBe('Aberta há 1 dia');
    // A abertura original fica antes, com a data do cartão; a reabertura diz o motivo (M05).
    expect(model.steps[0]).toEqual({ title: 'Aberta', detail: '20 out, 08:12', state: 'done' });
    expect(model.steps[1]).toEqual({
      title: 'Reaberta após contestação',
      detail: '22 out, 10:00 · há 1 dia',
      state: 'current',
    });
  });

  it('open request without address or note shows the unnamed point and skips the note', () => {
    const model = toDetailModel(detail({ address: null, description: '' }), NOW);
    expect(model.facts.map((f) => f.label)).toEqual(['Local', 'Aberta em']);
    expect(model.facts[0]!.value).toBe('Local marcado no mapa');
  });

  it('in progress names the team or falls back', () => {
    const inProgress = {
      status: 'in_progress' as const,
      statusChangedAt: ASSIGNED,
      timeline: [
        { status: 'open' as const, at: OPENED },
        { status: 'in_progress' as const, at: ASSIGNED },
      ],
    };
    const withTeam = toDetailModel(
      detail({ ...inProgress, team: { name: 'Equipe Obras · Centro' } }),
      NOW,
    );
    expect(withTeam.notice).toMatchObject({
      tone: 'progress',
      icon: 'HardHat',
      title: 'Em atendimento há 2 dias',
      text: 'A Equipe Obras · Centro está cuidando da sua solicitação. Você recebe um aviso quando o serviço for concluído.',
    });
    expect(withTeam.footer).toBeNull();
    expect(withTeam.steps.slice(0, 2)).toEqual([
      { title: 'Aberta', detail: '20 out, 08:12', state: 'done' },
      {
        title: 'Em atendimento',
        detail: 'Equipe Obras · Centro · desde 21 out, 14:30',
        state: 'current',
      },
    ]);

    const withoutTeam = toDetailModel(detail(inProgress), NOW);
    expect(withoutTeam.notice.text).toBe(
      'A prefeitura está cuidando da sua solicitação. Você recebe um aviso quando o serviço for concluído.',
    );
    expect(withoutTeam.steps[1]!.detail).toBe('desde 21 out, 14:30');
  });

  it('pending the utility explains the wait for the water and sewage company', () => {
    const model = toDetailModel(
      detail({ status: 'pending_utility', statusChangedAt: ASSIGNED }),
      NOW,
    );
    expect(model.notice).toMatchObject({
      tone: 'open',
      icon: 'CirclePause',
      title: 'Pendente (concessionária) há 2 dias',
      text: 'O reparo depende da concessionária responsável (a empresa de água, esgoto ou energia). Quando ela terminar a parte dela, a prefeitura retoma o serviço. Você recebe um aviso quando isso acontecer.',
    });
  });

  it('pending from the triage: the pending step is current with the note, before the attendance', () => {
    const pendingAt = '2026-10-21T13:00:00.000Z'; // 21 out, 10:00
    const model = toDetailModel(
      detail({
        status: 'pending_utility',
        statusChangedAt: pendingAt,
        timeline: [
          { status: 'open', at: OPENED },
          {
            status: 'pending_utility',
            at: pendingAt,
            publicComment: 'Protocolo 123 na concessionária',
          },
        ],
      }),
      NOW,
    );
    expect(model.steps.map((step) => [step.title, step.state])).toEqual([
      ['Aberta', 'done'],
      ['Pendente (concessionária)', 'current'],
      ['Em atendimento', 'future'],
      ['Conclusão pela equipe', 'future'],
      ['Sua confirmação', 'future'],
    ]);
    expect(model.steps[1]?.detail).toBe('21 out, 10:00 · Protocolo 123 na concessionária');
    expect(model.canCancel).toBe(false);
    expect(model.footer).toBeNull();
  });

  it('pending from the execution comes after the attendance; resumed, it is done before it', () => {
    const pendingAt = '2026-10-22T13:00:00.000Z';
    const pending = detail({
      status: 'pending_utility',
      statusChangedAt: pendingAt,
      timeline: [
        { status: 'open', at: OPENED },
        { status: 'in_progress', at: ASSIGNED },
        { status: 'pending_utility', at: pendingAt },
      ],
    });
    expect(toDetailModel(pending, NOW).steps.map((step) => [step.title, step.state])).toEqual([
      ['Aberta', 'done'],
      ['Em atendimento', 'done'],
      ['Pendente (concessionária)', 'current'],
      ['Conclusão pela equipe', 'future'],
      ['Sua confirmação', 'future'],
    ]);
    // Sem observação, só a data.
    expect(toDetailModel(pending, NOW).steps[2]?.detail).toBe('22 out, 10:00');

    const resumedAt = '2026-10-23T12:00:00.000Z';
    const resumed = toDetailModel(
      detail({
        status: 'in_progress',
        statusChangedAt: resumedAt,
        team: { name: 'Equipe Sul' },
        timeline: [...pending.timeline, { status: 'in_progress', at: resumedAt }],
      }),
      NOW,
    );
    expect(resumed.steps.map((step) => [step.title, step.state])).toEqual([
      ['Aberta', 'done'],
      ['Pendente (concessionária)', 'done'],
      ['Em atendimento', 'current'],
      ['Conclusão pela equipe', 'future'],
      ['Sua confirmação', 'future'],
    ]);
  });

  describe('history order with the utility pending (#14)', () => {
    const t = (day: number, hour = 12) => new Date(Date.UTC(2026, 9, day, hour + 3)).toISOString(); // hora de São Paulo
    const shape = (model: ReturnType<typeof toDetailModel>) =>
      model.steps.map((step) => `${step.title}:${step.state}`);
    /** Nada concluído depois da etapa atual, e no máximo uma atual. */
    const coherent = (model: ReturnType<typeof toDetailModel>) => {
      const states = model.steps.map((step) => step.state);
      const current = states.indexOf('current');
      expect(states.filter((state) => state === 'current').length).toBeLessThanOrEqual(1);
      if (current >= 0) expect(states.slice(current + 1)).not.toContain('done');
    };

    it('pending, resumed and pending again keeps the order of events', () => {
      const timeline: RequestDetail['timeline'] = [
        { status: 'open', at: OPENED },
        { status: 'pending_utility', at: t(21), publicComment: 'Primeira' },
        { status: 'in_progress', at: t(22) },
        { status: 'pending_utility', at: t(23, 8), publicComment: 'Segunda' },
      ];
      const model = toDetailModel(
        detail({ status: 'pending_utility', statusChangedAt: t(23, 8), timeline }),
        NOW,
      );
      expect(shape(model)).toEqual([
        'Aberta:done',
        'Pendente (concessionária):done',
        'Em atendimento:done',
        'Pendente (concessionária):current',
        'Conclusão pela equipe:future',
        'Sua confirmação:future',
      ]);
      expect(model.steps[3]?.detail).toBe('23 out, 08:00 · Segunda');
      coherent(model);
    });

    it('sent back to the triage: Aberta keeps its date and the return is the current step', () => {
      const timeline: RequestDetail['timeline'] = [
        { status: 'open', at: OPENED },
        { status: 'in_progress', at: ASSIGNED },
        { status: 'pending_utility', at: t(22) },
        { status: 'open', at: t(23, 9) },
      ];
      const back = toDetailModel(
        detail({ status: 'open', statusChangedAt: t(23, 9), timeline }),
        NOW,
      );
      expect(back.steps[0]).toEqual({ title: 'Aberta', detail: '20 out, 08:12', state: 'done' });
      expect(shape(back)).toEqual([
        'Aberta:done',
        'Pendente (concessionária):done',
        'De volta à análise da prefeitura:current',
        'Em atendimento:future',
        'Conclusão pela equipe:future',
        'Sua confirmação:future',
      ]);
      expect(back.steps[2]?.detail).toBe('23 out, 09:00 · hoje');
      expect(back.canCancel).toBe(true);
      coherent(back);

      // Depois recusada: as datas seguem em ordem.
      const rejectedAt = t(23, 10);
      const rejected = toDetailModel(
        detail({
          status: 'rejected',
          statusChangedAt: rejectedAt,
          rejection: { at: rejectedAt, reason: 'Não é da prefeitura.' },
          timeline: [...timeline, { status: 'rejected', at: rejectedAt }],
        }),
        NOW,
      );
      expect(shape(rejected)).toEqual([
        'Aberta:done',
        'Pendente (concessionária):done',
        'De volta à análise da prefeitura:done',
        'Recusada:rejected',
      ]);
    });

    it('sent back to the triage and then assigned again', () => {
      const model = toDetailModel(
        detail({
          status: 'in_progress',
          statusChangedAt: t(23, 10),
          timeline: [
            { status: 'open', at: OPENED },
            { status: 'pending_utility', at: t(21) },
            { status: 'open', at: t(22) },
            { status: 'in_progress', at: t(23, 10) },
          ],
        }),
        NOW,
      );
      expect(shape(model)).toEqual([
        'Aberta:done',
        'Pendente (concessionária):done',
        'De volta à análise da prefeitura:done',
        'Em atendimento:current',
        'Conclusão pela equipe:future',
        'Sua confirmação:future',
      ]);
      coherent(model);
    });

    it('a contest after a pending period still restarts the history from the reopening', () => {
      const model = toDetailModel(
        detail({
          status: 'open',
          statusChangedAt: t(23, 9),
          timeline: [
            { status: 'open', at: OPENED },
            { status: 'pending_utility', at: t(21, 8) },
            { status: 'in_progress', at: t(21, 10) },
            { status: 'awaiting_confirmation', at: t(22) },
            { status: 'open', at: t(23, 9) },
          ],
        }),
        NOW,
      );
      expect(shape(model)).toEqual([
        'Aberta:done',
        'Reaberta após contestação:current',
        'Em atendimento:future',
        'Conclusão pela equipe:future',
        'Sua confirmação:future',
      ]);
    });
  });

  it('a visible pending station does not repeat the note already on the status step', () => {
    const pendingAt = '2026-10-21T13:00:00.000Z';
    const note = 'Protocolo 123 na concessionária';
    const model = toDetailModel(
      detail({
        status: 'pending_utility',
        statusChangedAt: pendingAt,
        timeline: [
          { status: 'open', at: OPENED },
          { status: 'pending_utility', at: pendingAt, publicComment: note },
          {
            status: 'pending_utility',
            at: pendingAt,
            stationName: 'Secretaria de Obras',
            publicComment: note,
          },
        ],
      }),
      NOW,
    );
    const texts = model.steps.map((step) => step.detail).join(' | ');
    expect(texts.split(note)).toHaveLength(2);
    expect(
      model.steps.find((s) => s.title === 'Encaminhada para Secretaria de Obras')?.detail,
    ).toBe('21 out, 10:00');
  });

  it('awaiting confirmation shows before and after, report and confirm footer', () => {
    const model = toDetailModel(
      detail({
        status: 'awaiting_confirmation',
        statusChangedAt: PUBLISHED,
        team: { name: 'Equipe Obras · Centro' },
        completion: {
          publicNote: 'Buraco tapado com asfalto a quente.',
          publishedAt: PUBLISHED,
          photos: [photo(3, PUBLISHED)],
        },
        timeline: [
          { status: 'open', at: OPENED },
          { status: 'in_progress', at: ASSIGNED },
          { status: 'awaiting_confirmation', at: PUBLISHED },
        ],
      }),
      NOW,
    );
    expect(model.notice).toEqual({
      tone: 'awaiting',
      icon: 'CircleAlert',
      title: 'A prefeitura concluiu o atendimento',
      text: 'Confira as fotos e diga se o problema foi resolvido. Sem resposta, confirmamos automaticamente em 7 dias.',
    });
    expect(model.before).toHaveLength(2);
    expect(model.after).toEqual([photo(3, PUBLISHED)]);
    expect(model.report).toEqual({
      kind: 'team',
      title: 'Equipe Obras · Centro',
      date: 'Concluído em 22 out, 15:40',
      text: 'Buraco tapado com asfalto a quente.',
    });
    expect(model.footer).toBe('confirm_contest');
    expect(model.steps).toEqual([
      { title: 'Aberta', detail: '20 out, 08:12', state: 'done' },
      { title: 'Em atendimento', detail: 'Equipe Obras · Centro · 21 out, 14:30', state: 'done' },
      { title: 'Concluída pela equipe', detail: '22 out, 15:40', state: 'done' },
      { title: 'Sua confirmação', detail: 'Aguardando você', state: 'waiting' },
    ]);
    expect(toGalleryPhotos(model).map((p) => p.caption)).toEqual([
      'Sua foto · abertura',
      'Sua foto · abertura',
      'Depois do atendimento',
    ]);
    expect(toGalleryPhotos(model)[2]!.meta).toBe(
      '22 out 2026, 15:40 · Rua das Flores, 120 — Centro',
    );
  });

  it('tenant that left the service shows the central phone and no confirm footer', () => {
    const model = toDetailModel(
      detail({
        status: 'awaiting_confirmation',
        serviceEnded: { tenantName: 'Prefeitura de Goiânia', centralPhone: '(62) 3524-1000' },
      }),
      NOW,
    );
    expect(model.notice).toMatchObject({
      title: 'A prefeitura não atende mais pelo Alô Cidadão',
      text: 'A Prefeitura de Goiânia não atende mais pelo Alô Cidadão. Para acompanhar, ligue para a central: (62) 3524-1000.',
    });
    expect(model.footer).toBeNull();

    const open = toDetailModel(
      detail({
        status: 'open',
        serviceEnded: { tenantName: 'Prefeitura de Goiânia', centralPhone: null },
      }),
      NOW,
    );
    expect(open.notice.text).toBe(
      'A Prefeitura de Goiânia não atende mais pelo Alô Cidadão. Para acompanhar, procure a prefeitura.',
    );
    // Cancelar continua: só fecha o que é do cidadão.
    expect(open.canCancel).toBe(true);

    // Já encerrada: o aviso do status continua.
    const done = toDetailModel(
      detail({
        status: 'completed',
        serviceEnded: { tenantName: 'Prefeitura de Goiânia', centralPhone: null },
      }),
      NOW,
    );
    expect(done.notice.title).toBe('Problema resolvido');
  });

  it('rejected shows reason and two steps', () => {
    const at = '2026-10-20T19:05:00.000Z'; // 20 out, 16:05
    const model = toDetailModel(
      detail({
        status: 'rejected',
        statusChangedAt: at,
        rejection: { reason: 'O local fica numa rodovia estadual.', at },
        timeline: [
          { status: 'open', at: OPENED },
          { status: 'rejected', at },
        ],
      }),
      NOW,
    );
    expect(model.notice).toEqual({
      tone: 'rejected',
      icon: 'CircleX',
      title: 'Solicitação recusada',
      text: 'Veja abaixo o motivo informado pela prefeitura.',
    });
    expect(model.report).toEqual({
      kind: 'rejection',
      title: 'Motivo da recusa',
      date: '20 out, 16:05',
      text: 'O local fica numa rodovia estadual.',
    });
    expect(model.after).toBeNull();
    expect(model.footer).toBeNull();
    expect(model.steps).toEqual([
      { title: 'Aberta', detail: '20 out, 08:12', state: 'done' },
      { title: 'Recusada', detail: '20 out, 16:05', state: 'rejected' },
    ]);
  });

  it('completed and cancelled have no footer', () => {
    const confirmed = '2026-10-23T12:00:00.000Z'; // 23 out, 09:00
    const completed = toDetailModel(
      detail({
        status: 'completed',
        statusChangedAt: confirmed,
        team: { name: 'Equipe Obras · Centro' },
        completion: { publicNote: null, publishedAt: PUBLISHED, photos: [photo(3, PUBLISHED)] },
        timeline: [
          { status: 'open', at: OPENED },
          { status: 'in_progress', at: ASSIGNED },
          { status: 'awaiting_confirmation', at: PUBLISHED },
          { status: 'completed', at: confirmed },
        ],
      }),
      NOW,
    );
    expect(completed.footer).toBeNull();
    expect(completed.notice).toEqual({
      tone: 'done',
      icon: 'CircleCheck',
      title: 'Problema resolvido',
      text: 'Obrigado por avisar a prefeitura. Esta solicitação foi encerrada.',
    });
    expect(completed.after).toHaveLength(1);
    expect(completed.report).toMatchObject({ kind: 'team', text: null });
    expect(completed.steps.map((s) => [s.title, s.state])).toEqual([
      ['Aberta', 'done'],
      ['Em atendimento', 'done'],
      ['Concluída pela equipe', 'done'],
      ['Sua confirmação', 'done'],
    ]);
    expect(completed.steps[3]!.detail).toBe('23 out, 09:00');

    const cancelledAt = '2026-10-21T12:00:00.000Z'; // 21 out, 09:00
    const cancelled = toDetailModel(
      detail({
        status: 'cancelled',
        statusChangedAt: cancelledAt,
        timeline: [
          { status: 'open', at: OPENED },
          { status: 'cancelled', at: cancelledAt },
        ],
      }),
      NOW,
    );
    expect(cancelled.footer).toBeNull();
    expect(cancelled.notice).toEqual({
      tone: 'open',
      icon: 'Ban',
      title: 'Cancelada',
      text: 'Você cancelou esta solicitação.',
    });
    expect(cancelled.steps).toEqual([
      { title: 'Aberta', detail: '20 out, 08:12', state: 'done' },
      { title: 'Cancelada', detail: '21 out, 09:00', state: 'rejected' },
    ]);
  });

  it('shows visible station forwarding steps without exposing internal workflow details', () => {
    const forwardedAt = '2026-10-20T15:30:00.000Z'; // 20 out, 12:30
    const model = toDetailModel(
      detail({
        status: 'in_progress',
        statusChangedAt: ASSIGNED,
        timeline: [
          { status: 'open', at: OPENED },
          {
            status: 'open',
            at: forwardedAt,
            stationName: 'Secretaria de Obras',
          },
          { status: 'in_progress', at: ASSIGNED },
        ],
      }),
      NOW,
    );
    expect(model.steps[0]).toEqual({ title: 'Aberta', detail: '20 out, 08:12', state: 'done' });
    expect(model.steps[1]).toEqual({
      title: 'Encaminhada para Secretaria de Obras',
      detail: '20 out, 12:30',
      state: 'done',
    });
    expect(model.steps[2]?.title).toBe('Em atendimento');
  });
});

describe('gallery and actions', () => {
  it('parses the gallery photos and ignores a broken parameter', () => {
    const photos = [{ url: 'https://fotos/1.jpg', caption: 'Sua foto · abertura', meta: 'x' }];
    expect(parseGalleryPhotos(JSON.stringify(photos))).toEqual(photos);
    expect(parseGalleryPhotos('{nope')).toEqual([]);
    expect(parseGalleryPhotos(undefined)).toEqual([]);
    expect(parseGalleryPhotos(JSON.stringify([{ url: 1 }]))).toEqual([]);
  });

  it('gallery labels contest photos as Sua foto · contestação', () => {
    const model = toDetailModel(
      detail({
        photos: [
          photo(1, OPENED),
          { url: 'https://fotos/2.jpg', takenAt: OPENED, purpose: 'contest' as const },
          photo(3, OPENED),
        ],
      }),
      NOW,
    );
    expect(toGalleryPhotos(model).map((p) => p.caption)).toEqual([
      'Sua foto · abertura',
      'Sua foto · contestação',
      'Sua foto · abertura',
    ]);
  });

  it('action errors explain the missing network and a status that changed', () => {
    const offline = { kind: 'message', message: 'Sem internet. Tente de novo quando conectar.' };
    const fallback = { kind: 'message', message: 'Algo deu errado. Tente de novo.' };
    expect(actionFailure(new TypeError('Network request failed'))).toEqual(offline);
    expect(actionFailure(new ApiTimeoutError())).toEqual(offline);
    // Falha de transporte no upload (fetch sem resposta).
    expect(actionFailure(new NetworkError('Network request failed'))).toEqual(offline);
    expect(actionFailure(new ApiError(409, { code: 'invalid_status' }))).toEqual({
      kind: 'message',
      message: 'A situação desta solicitação mudou. Confira de novo.',
    });
    expect(actionFailure(new ApiError(409, { code: 'tenant_suspended' }))).toEqual({
      kind: 'message',
      message: 'A prefeitura não atende mais pelo Alô Cidadão.',
    });
    expect(actionFailure(new ApiError(500, null))).toEqual(fallback);
    // O servidor respondeu: não é falta de internet.
    expect(actionFailure(new NetworkError('put_403'))).toEqual(fallback);
    expect(actionFailure(new NetworkError('uploads_503'))).toEqual(fallback);
    expect(actionFailure(new NetworkError('invalid_presign_response'))).toEqual(fallback);
    expect(actionFailure(new UploadRejectedError('storage_not_configured'))).toEqual(fallback);
  });

  it('a refused session goes back to the login', () => {
    expect(actionFailure(new ApiError(401, { code: 'unauthorized' }))).toEqual({ kind: 'session' });
    expect(actionFailure(new NetworkError('unauthorized'))).toEqual({ kind: 'session' });
    expect(actionFailure(new NetworkError('signed_out'))).toEqual({ kind: 'session' });
  });
});
