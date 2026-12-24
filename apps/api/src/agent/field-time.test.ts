import { describe, expect, it } from 'vitest';
import { resolveFieldTime } from './field-time.js';

const at = (iso: string) => new Date(`2026-12-20T${iso}Z`);
const HOUR = 3600_000;

describe('resolveFieldTime', () => {
  it('relógio certo: feito às 9h e enviado às 18h fica 9h', () => {
    const result = resolveFieldTime({
      occurredAt: at('09:00:00'),
      sentAt: at('18:00:00'),
      receivedAt: at('18:00:01'),
      previousEventAt: at('08:00:00'),
    });
    expect(result).toEqual({ at: at('09:00:01'), adjusted: false, skewMs: 1000 });
  });

  it('relógio 3h atrasado e estável: corrige para a hora real', () => {
    const result = resolveFieldTime({
      occurredAt: at('06:00:00'),
      sentAt: at('15:00:00'),
      receivedAt: at('18:00:00'),
      previousEventAt: at('08:00:00'),
    });
    expect(result).toEqual({ at: at('09:00:00'), adjusted: false, skewMs: 3 * HOUR });
  });

  it('relógio 2h adiantado e estável: corrige para a hora real', () => {
    const result = resolveFieldTime({
      occurredAt: at('11:00:00'),
      sentAt: at('20:00:00'),
      receivedAt: at('18:00:00'),
      previousEventAt: at('08:00:00'),
    });
    expect(result).toEqual({ at: at('09:00:00'), adjusted: false, skewMs: -2 * HOUR });
  });

  it('sem sentAt (app antigo): vale occurredAt como veio', () => {
    const result = resolveFieldTime({
      occurredAt: at('09:00:00'),
      sentAt: null,
      receivedAt: at('18:00:00'),
      previousEventAt: at('08:00:00'),
    });
    expect(result).toEqual({ at: at('09:00:00'), adjusted: false, skewMs: null });
  });

  it('mais de 2 min no futuro: vale a chegada, com a marca', () => {
    const result = resolveFieldTime({
      occurredAt: at('18:02:01'),
      sentAt: null,
      receivedAt: at('18:00:00'),
      previousEventAt: null,
    });
    expect(result).toEqual({ at: at('18:00:00'), adjusted: true, skewMs: null });
  });

  it('até 2 min no futuro: fica na chegada, sem a marca', () => {
    const result = resolveFieldTime({
      occurredAt: at('18:02:00'),
      sentAt: null,
      receivedAt: at('18:00:00'),
      previousEventAt: null,
    });
    expect(result).toEqual({ at: at('18:00:00'), adjusted: false, skewMs: null });
  });

  it('antes do evento anterior (relógio trocado entre a ação e o envio): vale a chegada', () => {
    const result = resolveFieldTime({
      occurredAt: at('09:00:00'),
      sentAt: at('18:00:00'),
      receivedAt: at('18:00:00'),
      previousEventAt: at('10:00:00'),
    });
    expect(result).toEqual({ at: at('18:00:00'), adjusted: true, skewMs: 0 });
  });

  it('igual ao evento anterior é aceito', () => {
    const result = resolveFieldTime({
      occurredAt: at('10:00:00'),
      sentAt: at('18:00:00'),
      receivedAt: at('18:00:00'),
      previousEventAt: at('10:00:00'),
    });
    expect(result).toEqual({ at: at('10:00:00'), adjusted: false, skewMs: 0 });
  });

  it('data inválida vale a chegada', () => {
    const result = resolveFieldTime({
      occurredAt: new Date('x'),
      sentAt: null,
      receivedAt: at('18:00:00'),
      previousEventAt: null,
    });
    expect(result).toMatchObject({ at: at('18:00:00'), adjusted: true });
  });
});
