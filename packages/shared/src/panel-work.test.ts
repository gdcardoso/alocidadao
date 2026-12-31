import { describe, expect, it } from 'vitest';
import { fieldReportViewSchema } from './panel.js';
import {
  inProgressQuerySchema,
  isReviewLate,
  publishBodySchema,
  REWORK_REASON_LABELS,
  requestListQuerySchema,
  reworkBodySchema,
  utilityPendingResponseSchema,
  workOrderHeaderSchema,
} from './panel-work.js';

const ID_A = '11111111-1111-4111-8111-111111111111';

describe('publishBodySchema', () => {
  it('publish body trims the note and rejects 9 chars and repeated photo ids', () => {
    const ok = publishBodySchema.parse({
      publicNote: '  Buraco tapado.  ',
      publishedPhotoIds: [ID_A],
    });
    expect(ok.publicNote).toBe('Buraco tapado.');
    expect(
      publishBodySchema.safeParse({ publicNote: '123456789', publishedPhotoIds: [] }).success,
    ).toBe(false);
    expect(
      publishBodySchema.safeParse({ publicNote: '  123456789  ', publishedPhotoIds: [] }).success,
    ).toBe(false);
    expect(
      publishBodySchema.safeParse({ publicNote: '1234567890', publishedPhotoIds: [] }).success,
    ).toBe(true);
    expect(
      publishBodySchema.safeParse({ publicNote: '1234567890', publishedPhotoIds: [ID_A, ID_A] })
        .success,
    ).toBe(false);
    expect(
      publishBodySchema.safeParse({ publicNote: 'x'.repeat(1001), publishedPhotoIds: [] }).success,
    ).toBe(false);
  });
});

describe('reworkBodySchema', () => {
  it('rework body needs a reason and a 3-char message', () => {
    const base = { reasons: ['new_photos'], discardedPhotoIds: [], message: 'Foto ruim' };
    expect(reworkBodySchema.safeParse(base).success).toBe(true);
    expect(reworkBodySchema.safeParse({ ...base, reasons: [] }).success).toBe(false);
    expect(
      reworkBodySchema.safeParse({ ...base, reasons: ['new_photos', 'new_photos'] }).success,
    ).toBe(false);
    expect(reworkBodySchema.safeParse({ ...base, message: ' ab ' }).success).toBe(false);
    expect(reworkBodySchema.safeParse({ ...base, message: ' abc ' }).success).toBe(true);
  });

  it('has the labels of the reasons', () => {
    expect(REWORK_REASON_LABELS.return_to_site).toBe('Voltar ao local: serviço incompleto');
  });
});

describe('inProgressQuerySchema', () => {
  it('in progress query only accepts active work order statuses', () => {
    expect(inProgressQuerySchema.safeParse({ workOrderStatus: 'impeded' }).success).toBe(true);
    expect(inProgressQuerySchema.safeParse({ workOrderStatus: 'completed' }).success).toBe(false);
    expect(inProgressQuerySchema.safeParse({ workOrderStatus: 'cancelled' }).success).toBe(false);
    expect(inProgressQuerySchema.safeParse({}).success).toBe(true);
  });
});

describe('requestListQuerySchema', () => {
  it('request list query parses page and days from text', () => {
    expect(requestListQuerySchema.parse({})).toEqual({ days: 30, q: '', page: 1 });
    expect(
      requestListQuerySchema.parse({ page: '3', days: '7', q: 'rua', status: 'open' }),
    ).toEqual({
      page: 3,
      days: 7,
      q: 'rua',
      status: 'open',
    });
    expect(requestListQuerySchema.parse({ days: 'all' }).days).toBeNull();
    expect(requestListQuerySchema.safeParse({ page: '0' }).success).toBe(false);
    expect(requestListQuerySchema.safeParse({ page: 'abc' }).success).toBe(false);
    expect(requestListQuerySchema.safeParse({ q: 'x'.repeat(201) }).success).toBe(false);
  });
});

describe('isReviewLate', () => {
  it('review is late from 24 hours', () => {
    const now = new Date('2026-10-26T12:00:00Z');
    expect(isReviewLate(new Date('2026-10-25T12:00:00Z'), now)).toBe(true);
    expect(isReviewLate(new Date('2026-10-25T12:00:01Z'), now)).toBe(false);
  });
});

describe('utilityPendingResponseSchema (#14)', () => {
  it('accepts the list of pending occurrences', () => {
    const item = {
      occurrenceId: '6f1c1c1e-0000-4000-8000-000000000001',
      protocol: '2026-000123',
      categoryId: '6f1c1c1e-0000-4000-8000-000000000002',
      categoryName: 'Buraco na via',
      icon: null,
      iconGroup: 'infrastructure',
      address: 'Rua 1137, 85',
      departmentName: 'Obras',
      pendingSince: '2026-12-01T12:00:00.000Z',
      openedAt: '2026-11-30T09:53:00.000Z',
      requestCount: 2,
    };
    expect(utilityPendingResponseSchema.parse({ total: 1, items: [item] })).toEqual({
      total: 1,
      items: [item],
    });
  });
});

describe('offline no painel (#22)', () => {
  const header = {
    workOrderId: ID_A,
    occurrenceId: ID_A,
    status: 'awaiting_review',
    categoryName: 'Buraco',
    icon: null,
    iconGroup: 'infrastructure',
    categoryId: ID_A,
    departmentName: 'Obras',
    defaultDeadlineDays: 5,
    address: null,
    teamId: ID_A,
    teamName: 'Asfalto',
    agentName: 'Ana',
    eventAt: '2026-12-20T12:00:00.000Z',
    distanceM: null,
    activeRequestCount: 1,
    managerInstructions: null,
  };

  it('o cabeçalho aceita o selo offline e também a ausência dele', () => {
    expect(workOrderHeaderSchema.safeParse(header).success).toBe(true);
    expect(workOrderHeaderSchema.safeParse({ ...header, offline: null }).success).toBe(true);
    const offline = { receivedAt: '2026-12-20T21:00:00.000Z', fieldTimeAdjusted: false };
    expect(workOrderHeaderSchema.parse({ ...header, offline }).offline).toEqual(offline);
  });

  it('registro de campo tem ação do agente, horas e fotos com id', () => {
    const report = {
      id: ID_A,
      workOrderId: ID_A,
      action: 'complete',
      note: 'Tapado',
      impedimentReason: null,
      occurredAt: '2026-12-20T12:00:00.000Z',
      receivedAt: '2026-12-20T21:00:00.000Z',
      agentName: 'Ana',
      teamName: 'Asfalto',
      workOrderStatus: 'cancelled',
      photos: [{ id: ID_A, url: 'https://x/a.jpg', takenAt: '2026-12-20T12:00:00.000Z' }],
    };
    expect(fieldReportViewSchema.safeParse(report).success).toBe(true);
    expect(fieldReportViewSchema.safeParse({ ...report, action: 'cancel' }).success).toBe(false);
  });
});
