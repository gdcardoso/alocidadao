import { describe, expect, it } from 'vitest';
import { addressOnlyNote, emptySearchText } from './search-text';

describe('emptySearchText', () => {
  it('com cara de protocolo, fala do protocolo', () => {
    expect(emptySearchText('999999').title).toBe(
      'Nenhum protocolo com o número 999999 nem endereço com “999999”.',
    );
    expect(emptySearchText('7').title).toBe('Nenhum protocolo com o número 7.');
    expect(emptySearchText('2026-7').title).toBe('Nenhum protocolo 2026-7.');
    expect(emptySearchText('7').help).toMatch(/Confira o número/);
  });

  it('texto ensina o formato', () => {
    expect(emptySearchText('zzz')).toEqual({
      title: 'Nada encontrado para “zzz”.',
      help: 'Busque pelo número do protocolo (7 ou 2026-000007) ou pelo endereço.',
    });
  });
});

describe('addressOnlyNote', () => {
  it('número que só achou endereços', () => {
    expect(addressOnlyNote('120', ['2026-000001'])).toBe(
      'Nenhum protocolo com o número 120. Endereços com “120”:',
    );
  });

  it('nada a dizer quando um resultado é o protocolo, ou não é número', () => {
    expect(addressOnlyNote('120', ['2026-000001', '2026-000120'])).toBeUndefined();
    expect(addressOnlyNote('rua', ['2026-000001'])).toBeUndefined();
    expect(addressOnlyNote('120', [])).toBeUndefined();
  });
});
