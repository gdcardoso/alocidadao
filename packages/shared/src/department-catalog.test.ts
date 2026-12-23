import { describe, expect, it } from 'vitest';
import {
  DEFAULT_CATALOG,
  DEFAULT_CATALOG_DEPARTMENTS,
  STAFF_AUDIT_ACTION_LABELS,
  tenantCreateBodySchema,
} from './backoffice.js';
import {
  STATION_LINK_MAX,
  departmentNameKey,
  catalogEntryCreateBodySchema,
  catalogEntryUpdateBodySchema,
  stationCreateBodySchema,
  stationUpdateBodySchema,
} from './workflow.js';

const ID = '7f0b1c2e-3d4a-4b5c-8d6e-0f1a2b3c4d5e';

describe('catálogo de secretarias: contratos', () => {
  it('as secretarias das categorias padrão são as três do catálogo, sem repetição', () => {
    expect(DEFAULT_CATALOG_DEPARTMENTS).toEqual(['Obras', 'Meio Ambiente', 'Serviços Públicos']);
    for (const category of DEFAULT_CATALOG) {
      expect(DEFAULT_CATALOG_DEPARTMENTS).toContain(category.department);
    }
  });

  it('ligar aceita de 1 a 100 secretarias do catálogo, ou uma nova pelo nome', () => {
    expect(stationCreateBodySchema.parse({ catalogIds: [ID] })).toEqual({ catalogIds: [ID] });
    expect(stationCreateBodySchema.safeParse({ catalogIds: [] }).success).toBe(false);
    expect(
      stationCreateBodySchema.safeParse({
        catalogIds: Array.from({ length: STATION_LINK_MAX + 1 }, () => ID),
      }).success,
    ).toBe(false);
    expect(stationCreateBodySchema.parse({ name: '  Juventude ' })).toEqual({
      name: 'Juventude',
      description: null,
    });
    // Não mistura as duas formas, nem aceita o tipo (não há mais promoção a central).
    expect(stationCreateBodySchema.safeParse({ catalogIds: [ID], name: 'Juventude' }).success).toBe(
      false,
    );
    expect(stationCreateBodySchema.safeParse({ name: 'Gabinete', kind: 'central' }).success).toBe(
      false,
    );
  });

  it('editar a secretaria da prefeitura não aceita promoção a central', () => {
    expect(stationUpdateBodySchema.safeParse({ kind: 'central' }).success).toBe(false);
    expect(stationUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(stationUpdateBodySchema.parse({ active: false })).toEqual({ active: false });
  });

  it('entrada do catálogo: nome de 2 a 60 caracteres e ao menos um campo na edição', () => {
    expect(catalogEntryCreateBodySchema.safeParse({ name: 'A' }).success).toBe(false);
    expect(catalogEntryCreateBodySchema.parse({ name: 'Cultura', description: '' })).toEqual({
      name: 'Cultura',
      description: null,
    });
    expect(catalogEntryUpdateBodySchema.safeParse({}).success).toBe(false);
    expect(catalogEntryUpdateBodySchema.safeParse({ origin: 'base' }).success).toBe(false);
    expect(catalogEntryUpdateBodySchema.parse({ active: false })).toEqual({ active: false });
  });

  it('cadastro de prefeitura: secretarias escolhidas opcionais, ids válidos', () => {
    const body = {
      ibgeCode: '5208707',
      displayName: 'Prefeitura de Goiânia',
      centralPhone: null,
      admin: { name: 'Maria Silva', cpf: '529.982.247-25', email: 'maria@cidade.gov.br' },
      contract: { plan: 'essential', includedPanelUsers: 50, startsOn: '2026-11-01', endsOn: null },
      copyDefaultCatalog: false,
    };
    expect(tenantCreateBodySchema.parse(body).departmentCatalogIds).toEqual([]);
    expect(tenantCreateBodySchema.safeParse({ ...body, departmentCatalogIds: ['x'] }).success).toBe(
      false,
    );
  });

  it('a chave de nome ignora maiúsculas, acentos e espaços, como no banco', () => {
    expect(departmentNameKey('  Meio   AMBIENTE ')).toBe('meio ambiente');
    expect(departmentNameKey('Saúde')).toBe(departmentNameKey('SAUDE'));
    // Igual ao banco: só os acentos do português e só espaços ASCII.
    expect(departmentNameKey('Ação\tSocial')).toBe('acao social');
    expect(departmentNameKey('Señal')).toBe('señal');
    expect(departmentNameKey('Obras\u00a0Públicas')).toBe('obras\u00a0publicas');
    expect(stationCreateBodySchema.parse({ name: 'Esporte    e Lazer' })).toMatchObject({
      name: 'Esporte e Lazer',
    });
  });

  it('as ações novas de auditoria têm rótulo em português', () => {
    expect(STAFF_AUDIT_ACTION_LABELS['station.link']).toBe('Ligou uma secretaria');
    expect(STAFF_AUDIT_ACTION_LABELS['station.unlink']).toBe('Desligou uma secretaria');
    expect(STAFF_AUDIT_ACTION_LABELS['department_catalog.create']).toBe(
      'Criou uma secretaria no catálogo',
    );
  });
});
