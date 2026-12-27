import { describe, expect, it } from 'vitest';
import { finishDraftKey, parseFinishDraft, photoFileName } from './finish-draft';

describe('finish draft', () => {
  it('keys the draft by work order and screen', () => {
    expect(finishDraftKey('wo-1', 'complete')).toBe('wo-1-complete');
    expect(finishDraftKey('wo-1', 'impediment')).toBe('wo-1-impediment');
  });

  it('reads a saved draft', () => {
    expect(
      parseFinishDraft(
        JSON.stringify({ note: 'Troquei a lâmpada', reason: 'inaccessible', photos: ['a-1.jpg'] }),
      ),
    ).toEqual({ note: 'Troquei a lâmpada', reason: 'inaccessible', photos: ['a-1.jpg'] });
  });

  it('keeps an untouched note as null and drops unknown reasons and odd photo names', () => {
    expect(
      parseFinishDraft(
        JSON.stringify({ note: null, reason: 'nope', photos: ['../x.jpg', 3, 'ok.jpg'] }),
      ),
    ).toEqual({ note: null, reason: null, photos: ['ok.jpg'] });
  });

  it('treats a broken file as no draft', () => {
    expect(parseFinishDraft('{')).toBeNull();
    expect(parseFinishDraft('null')).toBeNull();
  });

  it('takes the file name from a photo uri', () => {
    expect(photoFileName('file:///data/finish-drafts/wo-1-complete/ab-12.jpg')).toBe('ab-12.jpg');
  });
});
