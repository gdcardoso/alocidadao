import type { OccurrenceStepEventRow } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { contestInstructions, pendingContest } from './contest';

const event = (extra: Partial<OccurrenceStepEventRow>): OccurrenceStepEventRow => ({
  id: crypto.randomUUID(),
  eventKind: 'transition',
  fromStepId: null,
  fromStepName: null,
  toStepId: null,
  toStepName: null,
  fromDepartmentName: null,
  toDepartmentName: null,
  transitionKey: null,
  transitionLabel: null,
  trigger: 'manual',
  actorName: null,
  comment: null,
  visibleToCitizen: false,
  opening: null,
  route: null,
  photoUrls: [],
  createdAt: '2026-12-20T13:00:00.000Z',
  ...extra,
});

const completed = event({ trigger: 'field_complete', comment: 'Troquei a lâmpada.' });
const published = event({ visibleToCitizen: true, comment: 'Lâmpada trocada.' });
const contested = event({
  trigger: 'citizen_contest',
  comment: 'Apagou de novo.',
  createdAt: '2026-12-21T09:00:00.000Z',
});

describe('pendingContest', () => {
  it('a contestação sem novo atendimento traz o comentário e o que tinha sido publicado', () => {
    expect(
      pendingContest([event({ eventKind: 'enter' }), completed, published, contested]),
    ).toEqual({
      at: '2026-12-21T09:00:00.000Z',
      comment: 'Apagou de novo.',
      previousNote: 'Lâmpada trocada.',
    });
  });

  it('reatribuir não resolve: só uma nova conclusão em campo encerra a contestação', () => {
    const reassigned = event({ trigger: 'manual' });
    expect(pendingContest([completed, published, contested, reassigned])).not.toBeNull();
    expect(pendingContest([completed, published, contested, reassigned, completed])).toBeNull();
  });

  it('sem contestação, nada', () => {
    expect(pendingContest([event({ eventKind: 'enter' }), completed, published])).toBeNull();
  });

  it('as instruções sugeridas citam a reclamação', () => {
    expect(contestInstructions({ at: '', comment: 'Apagou de novo.', previousNote: null })).toBe(
      'Retorno: o cidadão contestou o atendimento anterior: “Apagou de novo.”',
    );
  });
});
