import { ApiError } from '@alocidadao/api-client';
import { describe, expect, it } from 'vitest';
import { actionFailedMessage } from './action-errors';

describe('actionFailedMessage', () => {
  it('says what was not done and what to do, by kind of failure', () => {
    expect(actionFailedMessage('Nada foi publicado.', new ApiError(500, { code: 'x' }))).toBe(
      'Nada foi publicado. Tente de novo.',
    );
    expect(actionFailedMessage('Nada foi publicado.', new TypeError('Failed to fetch'))).toBe(
      'Nada foi publicado. Confira sua internet e tente de novo.',
    );
  });
});
