import { describe, expect, it } from 'vitest';
import { fitWithin } from './photo-upload';

describe('fitWithin (#11)', () => {
  it('reduz o lado maior para 1.600 px mantendo a proporção', () => {
    expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 });
    expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 });
  });

  it('foto menor não aumenta', () => {
    expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 });
  });
});
