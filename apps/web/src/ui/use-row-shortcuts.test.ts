import { describe, expect, it } from 'vitest';
import { drawerPrimaryAction, isTyping } from './use-row-shortcuts';

function input(type: string): HTMLInputElement {
  const el = document.createElement('input');
  el.type = type;
  return el;
}

describe('isTyping', () => {
  it('text fields block the shortcuts', () => {
    expect(isTyping(input('text'))).toBe(true);
    expect(isTyping(input('search'))).toBe(true);
    expect(isTyping(input('date'))).toBe(true);
    expect(isTyping(document.createElement('textarea'))).toBe(true);
    expect(isTyping(document.createElement('select'))).toBe(true);
  });

  it('checkboxes, radios and buttons do not', () => {
    expect(isTyping(input('checkbox'))).toBe(false);
    expect(isTyping(input('radio'))).toBe(false);
    expect(isTyping(document.createElement('button'))).toBe(false);
    expect(isTyping(null)).toBe(false);
  });
});

describe('drawerPrimaryAction (A340)', () => {
  it('finds the enabled primary button in the open drawer footer only', () => {
    document.body.innerHTML = `
      <button data-variant="primary">Fora</button>
      <aside aria-label="Painel da ocorrência">
        <button data-variant="primary">No corpo</button>
        <footer>
          <button data-variant="secondary">Recusar</button>
          <button data-variant="primary" disabled>Desligado</button>
          <button data-variant="primary">Atribuir</button>
        </footer>
      </aside>`;
    expect(drawerPrimaryAction()?.textContent).toBe('Atribuir');
    document.body.innerHTML = '<aside aria-label="Painel da ocorrência"><footer></footer></aside>';
    expect(drawerPrimaryAction()).toBeNull();
    document.body.innerHTML = '';
  });
});
