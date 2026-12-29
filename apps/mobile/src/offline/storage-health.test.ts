import { describe, expect, it } from 'vitest';
import {
  LOW_STORAGE_BYTES,
  LOW_STORAGE_TEXT,
  STALLED_AFTER_MS,
  SERVER_STALLED_TEXT,
  STALLED_TEXT,
  lowStorageWarning,
  stalledSendsWarning,
} from './storage-health';
import { makeItem } from './test-helpers';

const NOW = 10 * STALLED_AFTER_MS;

describe('lowStorageWarning (#22)', () => {
  it('avisa abaixo de 200 MB; sem medida, não avisa', () => {
    expect(LOW_STORAGE_BYTES).toBe(200 * 1024 * 1024);
    expect(lowStorageWarning(LOW_STORAGE_BYTES - 1)).toBe(LOW_STORAGE_TEXT);
    expect(lowStorageWarning(LOW_STORAGE_BYTES)).toBeNull();
    expect(lowStorageWarning(null)).toBeNull();
    expect(lowStorageWarning(Number.NaN)).toBeNull();
    expect(LOW_STORAGE_TEXT).toBe(
      'Pouco espaço no celular. Libere espaço para as fotos não se perderem.',
    );
  });
});

describe('stalledSendsWarning (#22)', () => {
  const pending = (id: string, createdAt: number, status: 'pending' | 'failed' = 'pending') =>
    makeItem({ id, createdAt, status });

  it('envio esperando há mais de 24 h', () => {
    expect(stalledSendsWarning([pending('a', NOW - STALLED_AFTER_MS)], NOW)).toBeNull();
    expect(stalledSendsWarning([pending('a', NOW - STALLED_AFTER_MS - 1)], NOW)).toBe(STALLED_TEXT);
    expect(STALLED_TEXT).toBe(
      'Há envios esperando sinal há muito tempo. Procure um lugar com internet.',
    );
  });

  it('mais de 10 esperando; falhas e enviados não contam', () => {
    const ten = Array.from({ length: 10 }, (_, i) => pending(`p${i}`, NOW));
    expect(stalledSendsWarning(ten, NOW)).toBeNull();
    expect(stalledSendsWarning([...ten, pending('x', NOW)], NOW)).toBe(STALLED_TEXT);
    expect(
      stalledSendsWarning([...ten, pending('f', NOW - 2 * STALLED_AFTER_MS, 'failed')], NOW),
    ).toBeNull();
  });
});

describe('envio parado por erro do servidor (audit F2)', () => {
  it('não culpa o sinal quando o primeiro da fila recebeu erro do servidor', () => {
    const old = NOW - STALLED_AFTER_MS - 1;
    expect(
      stalledSendsWarning([makeItem({ id: 'a', createdAt: old, lastError: 'http_503' })], NOW),
    ).toBe(SERVER_STALLED_TEXT);
    expect(
      stalledSendsWarning([makeItem({ id: 'a', createdAt: old, lastError: 'Aborted' })], NOW),
    ).toBe(STALLED_TEXT);
  });
});
