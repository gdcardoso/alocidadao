import { describe, expect, it } from 'vitest';
import { shortTransitionLabel } from './transition-label';

describe('shortTransitionLabel (A317)', () => {
  it('drops the "Pendente da/do" prefix and capitalizes the rest', () => {
    expect(shortTransitionLabel('Pendente da concessionária')).toBe('Concessionária');
    expect(shortTransitionLabel('Pendente do cidadão')).toBe('Cidadão');
  });

  it('keeps any other label', () => {
    expect(shortTransitionLabel('Enviar para campo')).toBe('Enviar para campo');
    expect(shortTransitionLabel('Pendente')).toBe('Pendente');
  });
});
