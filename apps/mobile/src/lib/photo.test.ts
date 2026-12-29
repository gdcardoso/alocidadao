import { describe, expect, it } from 'vitest';
import {
  PhotoTooLargeError,
  cameraErrorMessage,
  compressToTarget,
  fitWithin,
  pickPictureSize,
} from './photo';

describe('fitWithin', () => {
  it('fits landscape', () => expect(fitWithin(4000, 3000)).toEqual({ width: 1600, height: 1200 }));
  it('fits portrait', () => expect(fitWithin(3000, 4000)).toEqual({ width: 1200, height: 1600 }));
  it('keeps small photos', () => expect(fitWithin(800, 600)).toEqual({ width: 800, height: 600 }));
});

describe('compressToTarget', () => {
  it('stops at the first quality under the target', async () => {
    const sizes: Record<number, number> = { 0.7: 420_000, 0.6: 290_000, 0.5: 200_000 };
    const calls: number[] = [];
    const r = await compressToTarget(async (q) => (calls.push(q), { bytes: sizes[q]! }), {
      qualities: [0.7, 0.6, 0.5],
    });
    expect(r.bytes).toBe(290_000);
    expect(calls).toEqual([0.7, 0.6]);
  });

  it('returns the smallest attempt when none fits', async () => {
    const r = await compressToTarget(async (q) => ({ bytes: q * 1_000_000 }), {
      qualities: [0.7, 0.4],
    });
    expect(r.bytes).toBe(400_000);
  });

  it('discards the intermediate attempts', async () => {
    const discarded: number[] = [];
    const r = await compressToTarget(async (q) => ({ q, bytes: q * 1_000_000 }), {
      qualities: [0.7, 0.5, 0.4],
      targetBytes: 300_000,
      discard: (attempt) => discarded.push(attempt.q),
    });
    expect(r.q).toBe(0.4);
    expect(discarded).toEqual([0.7, 0.5]);
  });

  it('photo still too big after the last quality is refused', async () => {
    const discarded: number[] = [];
    const attempt = compressToTarget(async (q) => ({ q, bytes: 2_000_000 + q }), {
      qualities: [0.7, 0.4],
      maxBytes: 1_000_000,
      discard: (a) => discarded.push(a.q),
    });
    await expect(attempt).rejects.toBeInstanceOf(PhotoTooLargeError);
    // Nada fica no aparelho.
    expect(discarded).toEqual([0.7, 0.4]);
  });
});

describe('cameraErrorMessage', () => {
  it('never shows a technical message', () => {
    expect(cameraErrorMessage(new PhotoTooLargeError())).toBe(
      'A foto ficou grande demais. Tire outra.',
    );
    expect(cameraErrorMessage(new Error('Camera is not running'))).toBe(
      'Não foi possível usar a câmera. Tente de novo.',
    );
    expect(cameraErrorMessage('boom')).toBe('Não foi possível usar a câmera. Tente de novo.');
  });
});

describe('pickPictureSize (P3)', () => {
  it('escolhe o menor tamanho com 1600 px ou mais, na proporção do sensor', () => {
    const sizes = ['4000x3000', '3264x2448', '2048x1536', '1920x1080', '1600x1200', '1280x960'];
    expect(pickPictureSize(sizes)).toBe('1600x1200');
  });

  it('não troca a proporção do sensor (não corta a cena)', () => {
    expect(pickPictureSize(['4000x3000', '1920x1080', '2560x1920'])).toBe('2560x1920');
  });

  it('sem tamanho que sirva, fica o padrão da câmera', () => {
    expect(pickPictureSize(['1280x960', '640x480'])).toBeNull();
    expect(pickPictureSize(['Photo', 'High'])).toBeNull();
    expect(pickPictureSize([])).toBeNull();
  });
});
