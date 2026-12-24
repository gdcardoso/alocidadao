import { describe, expect, it } from 'vitest';
import { revealPoint } from './reveal-point';

const area = { left: 0, top: 0, right: 800, bottom: 400 };

describe('revealPoint', () => {
  it('elemento inteiro dentro da área: nada a fazer', () => {
    expect(revealPoint({ left: 10, top: 10, right: 230, bottom: 90 }, area)).toBeNull();
  });

  it('elemento fora, à direita: centraliza nele', () => {
    expect(revealPoint({ left: 900, top: 100, right: 1120, bottom: 180 }, area)).toEqual({
      x: 1010,
      y: 140,
    });
  });

  it('elemento cortado na borda também é trazido para dentro', () => {
    expect(revealPoint({ left: 700, top: 350, right: 920, bottom: 430 }, area)).toEqual({
      x: 810,
      y: 390,
    });
  });
});
