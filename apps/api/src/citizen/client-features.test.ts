import { parseClientFeatures, type RequestStatus } from '@alocidadao/shared';
import { describe, expect, it } from 'vitest';
import { detailForClient, forClient, occurrenceStatusForClient } from './client-features.js';

const legacy = parseClientFeatures(undefined);
const current = parseClientFeatures('pending-utility');

describe('client features (#14)', () => {
  it('rebaixa o status do cartão só para o app antigo e não copia o que não muda', () => {
    const card = { id: '1', status: 'pending_utility' as RequestStatus };
    expect(forClient(card, legacy)).toEqual({ id: '1', status: 'in_progress' });
    expect(forClient(card, current)).toBe(card);
    const open = { id: '2', status: 'open' as RequestStatus };
    expect(forClient(open, legacy)).toBe(open);
  });

  it('rebaixa o detalhe e cada item do histórico, mantendo a observação', () => {
    const detail = {
      status: 'pending_utility' as RequestStatus,
      timeline: [
        { status: 'open' as RequestStatus, at: 'a' },
        { status: 'pending_utility' as RequestStatus, at: 'b', publicComment: 'Vazamento' },
      ],
    };
    expect(detailForClient(detail, legacy)).toEqual({
      status: 'in_progress',
      timeline: [
        { status: 'open', at: 'a' },
        { status: 'in_progress', at: 'b', publicComment: 'Vazamento' },
      ],
    });
    expect(detailForClient(detail, current)).toEqual(detail);
  });

  it('status da ocorrência parecida: pendente só para o app novo; fora dos agrupáveis é erro', () => {
    expect(occurrenceStatusForClient('pending_utility', legacy)).toBe('in_progress');
    expect(occurrenceStatusForClient('pending_utility', current)).toBe('pending_utility');
    expect(occurrenceStatusForClient('triage', legacy)).toBe('triage');
    expect(() => occurrenceStatusForClient('merged', current)).toThrow(/inesperado/);
  });
});
