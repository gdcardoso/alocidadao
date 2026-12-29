import { describe, expect, it } from 'vitest';
import { BACKOFFICE_MENU } from './backoffice-menu';

describe('BACKOFFICE_MENU', () => {
  it('o catálogo de secretarias aparece também para o suporte, depois de Prefeituras', () => {
    const index = BACKOFFICE_MENU.findIndex((item) => item.to === '/backoffice/secretarias');
    expect(index).toBe(1);
    expect(BACKOFFICE_MENU[index]).toMatchObject({ label: 'Secretarias' });
    expect(BACKOFFICE_MENU[index]!.adminOnly).toBeUndefined();
  });

  it('Atividades fica entre Secretarias e Templates, também para o suporte', () => {
    const paths = BACKOFFICE_MENU.map((item) => item.to);
    const index = paths.indexOf('/backoffice/atividades');
    expect(paths[index - 1]).toBe('/backoffice/secretarias');
    expect(paths[index + 1]).toBe('/backoffice/templates');
    expect(BACKOFFICE_MENU[index]!.adminOnly).toBeUndefined();
  });
});
